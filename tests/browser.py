"""Offline model, camera lifecycle and sharing checks. Only synthetic video is used."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import copytree
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = "https://orenda.github.io/tefillin-alignment/"


class Server(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def exercise(browser, url, fallback):
    context = browser.new_context(viewport={"width": 360, "height": 780}, is_mobile=True)
    if fallback:
        # Simulate a device that rejects the tiny SIMD feature probe. The
        # fallback engine and model still have to load and run unchanged.
        context.add_init_script("""{
            const instantiate = WebAssembly.instantiate;
            WebAssembly.instantiate = (bytes, ...args) =>
                bytes instanceof Uint8Array && bytes.length < 64
                ? Promise.reject(new Error('SIMD unsupported')) : instantiate(bytes, ...args);
        }""")
    errors = []
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if "Content Security Policy" in msg.text else None)
    page.goto(url)
    page.wait_for_selector('#offline[data-state="ready"]')
    cache_name = page.evaluate("caches.keys().then(keys => keys[0])")
    assert cache_name.endswith(":13"), cache_name
    assets = page.evaluate("""async () => {
        const cache = await caches.open((await caches.keys())[0]);
        return (await cache.keys()).map(r => r.url.split('/').pop());
    }""")
    engine = "vision_wasm_nosimd_internal" if fallback else "vision_wasm_internal"
    assert sorted(a for a in assets if a.startswith("vision_wasm")) == [engine+".js", engine+".wasm"]
    assert "face_landmarker.task" in assets

    start_camera_overlay(page, url, fallback)
    page.goto(url)
    page.wait_for_selector('#offline[data-state="ready"]')

    context.set_offline(True)
    assert page.goto(url+"?private=1#ignore").from_service_worker
    guide = page.locator("#placement")
    guide.locator("summary").click()
    assert guide.locator("svg").count() == 2
    assert guide.locator("svg use").evaluate_all(
        "(nodes) => nodes.every(node => node.getBBox().width > 0)"
    )
    for width in (320, 390, 430):
        page.set_viewport_size({"width": width, "height": 820})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    guide.locator("summary").click()
    # Feed the real crop transform rotated frames with known landmark positions.
    directions = page.evaluate("""async () => {
        const {createDetector} = await import('./detector.js');
        const {draw} = await import('./app.js');
        const guide = document.querySelector('#guide');
        guide.width = 640;
        guide.height = 480;
        const overlay = guide.getContext('2d');
        const detect = createDetector();
        const frame = document.createElement('canvas');
        frame.width = frame.videoWidth = 640;
        frame.height = frame.videoHeight = 480;
        const ctx = frame.getContext('2d');
        const results = [];
        for (const angle of [-0.35, 0, 0.35]) {
          for (const [distance, strap] of [[60, false], [112, false], [92, true]]) {
            for (const offset of [-0.17, 0, 0.17]) {
              ctx.resetTransform();
              ctx.fillStyle = '#bbb';
              ctx.fillRect(0, 0, 640, 480);
              ctx.translate(320, 300);
              ctx.rotate(angle);
              ctx.scale(distance, distance);
              ctx.fillStyle = '#191919';
              if (strap) ctx.fillRect(-1.5, -1.44, 3, 0.08);
              const side = strap ? 0.65 : 0.36;
              ctx.fillRect(offset-side/2, -1.37-side/2, side, side);
              const face = [];
              for (const [index, x] of [[468, -0.5], [473, 0.5]]) {
                const point = ctx.getTransform().transformPoint({x, y:0});
                face[index] = {x:point.x/640, y:point.y/480};
              }
              const history = [];
              const frames = [0,100,200].map(t => detect(frame,face,history,t));
              const {tracking, state} = frames[2];
              results.push(state);
              draw(tracking, state);
              // Check all four edges in the tilted coordinate system, including
              // that neither the arrow nor the eye guide obscures the box.
              const box = tracking.box;
              const pixel = (x,y) => {
                const p = overlay.getTransform().transformPoint({x:box.x+x, y:box.y+y});
                return overlay.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data;
              };
              const radius = Math.max(2.5, Math.min(6, distance * 0.032));
              const padding = Math.max(radius, Math.min(box.width, box.height)*0.17);
              const w = box.width/2 + padding, h = box.height/2 + padding;
              for (const [x,y] of [[w,0],[-w,0],[0,h],[0,-h]]) {
                const [r,g,b,a] = pixel(x,y);
                if (a < 95 || (state === 'aligned' ? g <= r : r <= g)) throw Error('Missing outline');
              }
              for (const x of [-0.3, 0, 0.3]) {
                if (pixel(x * box.width, 0)[3]) throw Error('Obscured box');
              }
              if (offset && !pixel(-Math.sign(offset)*(w+3*radius),0)[3]) throw Error('Wrong arrow');
            }
          }
        }
        return results;
    }""")
    assert directions == ["left", "aligned", "right"] * 9, directions

    camera = page.locator("#camera")
    camera.click()
    page.wait_for_selector("#readout[data-state=face]")
    page.evaluate("document.querySelector('video').pause()")
    page.wait_for_selector("#readout[data-state=stalled]", timeout=3000)
    page.evaluate("document.querySelector('video').play()")
    page.wait_for_selector("#readout[data-state=face]")
    page.evaluate("""() => {
        window.track = document.querySelector('video').srcObject.getVideoTracks()[0];
        window.hidePage = () => {
            Object.defineProperty(document, 'hidden', {value: true, configurable: true});
            document.dispatchEvent(new Event('visibilitychange'));
            delete document.hidden;
        };
        hidePage();
    }""")
    assert page.evaluate("track.readyState") == "ended"
    assert camera.get_attribute("aria-pressed") == "false"
    camera.click()
    page.wait_for_selector("#readout[data-state=face]")
    page.evaluate("window.track = document.querySelector('video').srcObject.getVideoTracks()[0]")

    context.set_offline(False)
    requests = []

    def intercept(route):
        requests.append(route.request)
        route.fulfill(status=200, body="Test only", content_type="text/html")

    context.route("https://wa.me/**", intercept)
    with context.expect_page() as popup:
        page.locator("#share").click()
    popup.value.close()
    assert page.evaluate("track.readyState") == "ended"
    assert len(requests) == 1 and "referer" not in requests[0].headers
    params = parse_qs(urlsplit(requests[0].url).query)
    assert set(params) == {"text"} and params["text"][0].endswith("\n"+PUBLIC)
    assert "private" not in params["text"][0]

    page.evaluate("""() => {
        navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
            window.grant = () => resolve({getTracks: () => [{stop: () => window.released = true}]});
        });
    }""")
    camera.click()
    page.wait_for_selector("#readout[data-state=permission]")
    page.evaluate("hidePage(); grant()")
    page.wait_for_function("window.released")
    assert camera.get_attribute("aria-pressed") == "false"
    page.evaluate("""() => {
        navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotAllowedError'); };
    }""")
    camera.click()
    page.wait_for_selector("#readout[data-state=denied]")
    assert not errors, errors
    print(engine, "passed offline inference, background, restart, sharing, late grant and denial")
    context.close()


def overlay_stats(page):
    return page.evaluate("""() => {
        const guide = document.querySelector('#guide');
        const state = document.querySelector('#readout').dataset.state;
        const width = guide.width, height = guide.height;
        if (!width || !height) return {state, painted: 0, green: 0, yellow: 0, cyan: 0};
        const data = guide.getContext('2d').getImageData(0, 0, width, height).data;
        let painted = 0, green = 0, yellow = 0, cyan = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i+1], b = data[i+2], a = data[i+3];
          if (a <= 20) continue;
          painted++;
          if (g > 230 && r < 160 && b > 140 && g > r + 70) green++;
          if (r > 220 && g > 180 && b < 160 && r > b + 40) yellow++;
          if (b > 180 && g > 150 && r < 170 && b > r + 30) cyan++;
        }
        return {state, painted, green, yellow, cyan};
    }""")


def feed_scene(page):
    page.evaluate("""async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 480;
        const ctx = canvas.getContext('2d');
        window.__kind = 'face';
        window.__offset = 0;
        window.__yaw = 0;
        const paint = () => {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillStyle = '#bbb';
          ctx.fillRect(0, 0, 640, 480);
          ctx.save();
          ctx.translate(320, 240);
          ctx.rotate(window.__yaw || 0);
          ctx.fillStyle = '#d2b48c';
          ctx.beginPath();
          ctx.ellipse(0, 20, 90, 120, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#3a2a24';
          ctx.fillRect(-40, -138, 80, 18);
          ctx.fillStyle = '#222';
          ctx.beginPath(); ctx.arc(-30, 0, 8, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(30, 0, 8, 0, Math.PI * 2); ctx.fill();
          const d = 60, cx = (window.__offset || 0) * d, cy = -1.20 * d;
          ctx.fillStyle = '#191919';
          if (window.__kind === 'box') ctx.fillRect(cx - 14, cy - 14, 28, 28);
          if (window.__kind === 'oval') {
            ctx.beginPath(); ctx.ellipse(cx, cy, 16, 11, 0, 0, Math.PI * 2); ctx.fill();
          }
          if (window.__kind === 'dome') {
            ctx.beginPath(); ctx.ellipse(cx, cy + 8, 16, 14, 0, Math.PI, 0); ctx.closePath(); ctx.fill();
          }
          if (window.__kind === 'hair') {
            ctx.beginPath(); ctx.ellipse(cx, cy, 18, 9, 0, 0, Math.PI * 2); ctx.fill();
          }
          if (window.__kind === 'strap') ctx.fillRect(-2, -118, 4, 80);
          ctx.restore();
        };
        paint();
        const stream = canvas.captureStream(12);
        window.__scanFeed = {stream, timer: setInterval(paint, 80)};
        navigator.mediaDevices.getUserMedia = async () => stream;
    }""")


def start_camera_overlay(page, url, fallback):
    engine = "vision_wasm_nosimd_internal" if fallback else "vision_wasm_internal"
    page.goto(url)
    page.wait_for_selector('#offline[data-state="ready"]')
    feed_scene(page)
    page.locator("#camera").click()
    page.wait_for_function(
        "() => ['checking','unidentified'].includes(document.querySelector('#readout').dataset.state)",
        timeout=20000,
    )
    face = overlay_stats(page)
    assert face["painted"] > 0, (engine, "missing eye feedback", face)
    assert face["green"] == 0 and face["yellow"] == 0, (engine, face)
    page.evaluate("window.__kind = 'box'")
    page.wait_for_function(
        "() => document.querySelector('#readout').dataset.state === 'aligned'",
        timeout=8000,
    )
    box = overlay_stats(page)
    assert box["green"] > 0 and box["yellow"] == 0, (engine, box)
    page.evaluate("window.__kind = 'oval'")
    page.wait_for_timeout(900)
    oval = overlay_stats(page)
    assert oval["green"] == 0 and oval["yellow"] == 0, (engine, "oval guidance", oval)
    assert oval["state"] in ("unidentified", "checking"), (engine, oval)
    for kind in ("dome", "hair", "strap"):
        page.evaluate(f"window.__kind = '{kind}'")
        page.wait_for_timeout(700)
        stats = overlay_stats(page)
        assert stats["green"] == 0 and stats["yellow"] == 0, (engine, kind, stats)
    page.locator("#camera").click()
    page.evaluate("""() => {
        const feed = window.__scanFeed;
        if (feed) {
          clearInterval(feed.timer);
          feed.stream.getTracks().forEach(track => track.stop());
        }
    }""")
    print(engine, "start camera overlay", {"face": face, "box": box, "oval": oval})


def upgrade_cache(browser, root, url):
    worker = root / "sw.js"
    current = worker.read_text()
    worker.write_text(current.replace("const VERSION = '13';", "const VERSION = '6';", 1))
    context = browser.new_context()
    page = context.new_page()
    page.goto(url)
    page.wait_for_selector('#offline[data-state="ready"]')
    assert page.evaluate("caches.keys().then(keys => keys[0])").endswith(":6")
    worker.write_text(current)
    page.evaluate("navigator.serviceWorker.getRegistration().then(reg => reg.update())")
    page.wait_for_function("""async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        return Boolean(reg && (reg.waiting || (reg.active && reg.active.scriptURL)));
    }""")
    page.wait_for_timeout(500)
    context.close()
    context = browser.new_context()
    page = context.new_page()
    page.goto(url)
    page.wait_for_selector('#offline[data-state="ready"]')
    names = page.evaluate("caches.keys()")
    assert any(name.endswith(":13") for name in names), names
    assert not any(name.endswith(":6") for name in names), names
    context.close()
    print("service worker upgraded cache 6 -> 13")


def main():
    with TemporaryDirectory() as temp, sync_playwright() as pw:
        root = Path(temp) / "app"
        root.mkdir()
        for name in ["index.html","sw.js","app.js","style.css","detector.js","camera.js","manifest.webmanifest"]:
            (root/name).write_bytes((ROOT/name).read_bytes())
        for name in ["icons", "vendor"]:
            copytree(ROOT/name, root/name)
        handler = partial(Server, directory=temp)
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            url = f"http://127.0.0.1:{server.server_port}/app/"
            browser = pw.chromium.launch(channel="chrome", args=[
                "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
                "--enable-unsafe-swiftshader"])
            try:
                upgrade_cache(browser, root, url)
                exercise(browser, url, False)
                worker = root/"sw.js"
                worker.write_text("WebAssembly.validate = () => false;\n"+worker.read_text())
                exercise(browser, url, True)
            finally:
                browser.close()
                server.shutdown()


if __name__ == "__main__":
    main()
