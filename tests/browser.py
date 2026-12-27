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
    assets = page.evaluate("""async () => {
        const cache = await caches.open((await caches.keys())[0]);
        return (await cache.keys()).map(r => r.url.split('/').pop());
    }""")
    engine = "vision_wasm_nosimd_internal" if fallback else "vision_wasm_internal"
    assert sorted(a for a in assets if a.startswith("vision_wasm")) == [engine+".js", engine+".wasm"]
    assert "face_landmarker.task" in assets
    cache_names = page.evaluate("caches.keys()")
    assert any(name.endswith(":12") for name in cache_names), cache_names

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
              const detect = createDetector();
              const history = [];
              const before = [0,100,200].map(t => detect(frame,face,history,t).state);
              if (before.some(state => state !== 'tap')) throw Error('Guidance before tap: '+before);
              const center = ctx.getTransform().transformPoint({x:offset, y:-1.37});
              detect.tap({x:center.x, y:center.y});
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

    mapping = page.evaluate("""async () => {
        const {mapDisplayTap} = await import('./detector.js');
        const stage = document.querySelector('#stage');
        const video = document.querySelector('#video');
        video.style.objectFit = 'contain';
        const rect = stage.getBoundingClientRect();
        const contain = mapDisplayTap(rect.left + rect.width/2, rect.top + rect.height/2, {
            left: rect.left, top: rect.top, width: rect.width, height: rect.height,
            videoWidth: 640, videoHeight: 480, mirrored: true, objectFit: 'contain'
        });
        video.style.objectFit = 'cover';
        const cover = mapDisplayTap(rect.left + 8, rect.top + rect.height/2, {
            left: rect.left, top: rect.top, width: rect.width, height: rect.height,
            videoWidth: 640, videoHeight: 200, mirrored: true, objectFit: 'cover'
        });
        video.style.objectFit = '';
        return {contain, cover, width: rect.width, height: rect.height};
    }""")
    assert mapping["contain"] and abs(mapping["contain"]["x"] - 320) < 2, mapping
    assert mapping["cover"] and mapping["cover"]["x"] > 320, mapping

    assisted = page.evaluate("""async () => {
        const {createDetector} = await import('./detector.js');
        const detect = createDetector();
        const frame = document.createElement('canvas');
        frame.width = frame.videoWidth = 640;
        frame.height = frame.videoHeight = 480;
        const ctx = frame.getContext('2d');
        const draw = (offset=0, missing=false) => {
          ctx.setTransform(1,0,0,1,0,0);
          ctx.fillStyle = '#bbb';
          ctx.fillRect(0, 0, 640, 480);
          ctx.translate(320, 300);
          ctx.scale(92, 92);
          ctx.fillStyle = '#191919';
          ctx.fillRect(-1.5, -1.44, 3, 0.08);
          ctx.fillRect(offset-0.325, -1.37-0.325, 0.65, 0.65);
          if (missing) {
            ctx.fillStyle = '#bbb';
            ctx.fillRect(offset-0.325, -1.37+0.18, 0.14, 0.14);
          }
        };
        const face = [];
        for (const [index, x] of [[468, -0.5], [473, 0.5]]) {
          face[index] = {x:(320+x*92)/640, y:300/480};
        }
        const history = [];
        draw();
        const silent = [0,100,200].map(t => detect(frame, face, history, t).state);
        detect.tap({x: 320, y: 300-1.37*92});
        const locked = [0,100,200].map(t => detect(frame, face, history, t).state);
        detect.tap({x: 320, y: 250});
        const miss = detect(frame, face, history, 300).state;
        draw(0, true);
        detect.clear();
        detect(frame, face, history, 400);
        detect.tap({x: 320, y: 300-1.37*92});
        const imperfect = [500,600,700].map(t => detect(frame, face, history, t).state);
        const lostFace = detect(frame, null, history, 800).state;
        const afterFace = detect(frame, face, history, 900).state;
        return {silent, locked, miss, imperfect, lostFace, afterFace, lockedFlag: detect.locked()};
    }""")
    assert assisted["silent"] == ["tap", "tap", "tap"], assisted
    assert assisted["locked"] == ["uncertain", "uncertain", "aligned"], assisted
    assert assisted["miss"] == "tapmiss", assisted
    assert assisted["imperfect"][-1] == "aligned", assisted
    assert assisted["lostFace"] == "face", assisted
    assert assisted["afterFace"] == "tap", assisted
    assert assisted["lockedFlag"] is False

    races = page.evaluate("""async () => {
        const {createDetector} = await import('./detector.js');
        const {createCamera} = await import('./camera.js');
        const face = [];
        for (const [index, x] of [[468, -0.5], [473, 0.5]]) {
          face[index] = {x:(320+x*92)/640, y:300/480};
        }
        const frame = document.createElement('canvas');
        frame.width = frame.videoWidth = 640;
        frame.height = frame.videoHeight = 480;
        const ctx = frame.getContext('2d');
        const paint = (square, shift=0) => {
          ctx.setTransform(1,0,0,1,0,0);
          ctx.fillStyle = '#bbb';
          ctx.fillRect(0, 0, 640, 480);
          if (!square) return;
          ctx.fillStyle = '#191919';
          ctx.fillRect(320+shift-30, 300-1.37*92-30, 60, 60);
        };
        const faceRace = [];
        for (const shift of [0, 40]) {
          const detect = createDetector();
          const history = [];
          paint(false);
          detect(frame, face, history, 0);
          detect.tap({x:320+shift, y:300-1.37*92});
          const lost = detect(frame, null, history, 100).state;
          paint(true, shift);
          const restored = [200,300,400].map(t => detect(frame, face, history, t).state);
          faceRace.push({lost, restored, locked: detect.locked()});
        }

        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        const seen = [];
        const detect = (source, landmarks, history, now, assist) => {
          seen.push(assist ?? null);
          return {state: 'tap'};
        };
        detect.clear = () => {};
        detect.tap = () => {};
        const camera = createCamera(video, detect, () => {});
        await camera.start();
        const started = Date.now();
        while (!seen.length && Date.now() - started < 8000) await new Promise(r => setTimeout(r, 50));
        camera.tap({x:320, y:174});
        video.pause();
        await new Promise(r => setTimeout(r, 700));
        camera.tap({x:320, y:174});
        const queuedAfterStall = seen.length;
        await video.play();
        const resume = Date.now();
        while (seen.length === queuedAfterStall && Date.now() - resume < 3000) await new Promise(r => setTimeout(r, 50));
        camera.stop();
        return {faceRace, stallAssist: seen.slice(queuedAfterStall)};
    }""")
    for race in races["faceRace"]:
        assert race["lost"] == "face", races
        assert race["locked"] is False, races
        assert all(state in ("tap", "tapmiss") for state in race["restored"]), races
    assert races["stallAssist"], races
    assert all(assist is None or "tap" not in assist for assist in races["stallAssist"]), races

    page.set_viewport_size({"width": 1100, "height": 800})
    page.evaluate("document.querySelector('#tapTarget').hidden = false")
    tap = page.locator("#tapTarget")
    tap.hover()
    hover_bg = page.evaluate("getComputedStyle(document.querySelector('#tapTarget')).backgroundColor")
    tap.click()
    click_bg = page.evaluate("getComputedStyle(document.querySelector('#tapTarget')).backgroundColor")
    assert hover_bg in ("rgba(0, 0, 0, 0)", "transparent"), hover_bg
    assert click_bg in ("rgba(0, 0, 0, 0)", "transparent"), click_bg
    page.set_viewport_size({"width": 360, "height": 780})
    page.evaluate("""() => {
        const target = document.querySelector('#tapTarget');
        target.hidden = false;
        target.dispatchEvent(new PointerEvent('pointerup', {bubbles: true, clientX: 180, clientY: 220}));
    }""")

    for width in (360, 390):
        page.set_viewport_size({"width": width, "height": 820})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    storage = page.evaluate("""async () => ({
        local: localStorage.length,
        session: sessionStorage.length,
        idb: indexedDB.databases ? (await indexedDB.databases()).length : 0
    })""")
    assert storage == {"local": 0, "session": 0, "idb": 0}, storage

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
                exercise(browser, url, False)
                worker = root/"sw.js"
                worker.write_text("WebAssembly.validate = () => false;\n"+worker.read_text())
                exercise(browser, url, True)
            finally:
                browser.close()
                server.shutdown()


if __name__ == "__main__":
    main()
