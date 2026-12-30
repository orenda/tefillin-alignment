"""Offline model, camera lifecycle, overlay honesty and sharing checks. Only synthetic video is used."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import copytree
from subprocess import check_output
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = "https://orenda.github.io/tefillin-alignment/"
V6 = "bc3f71e4e88d0831d2c51351ff3634bf611c6228"
FORBIDDEN = (
    "Move left",
    "Move right",
    "Centered left to right",
    "הזז שמאלה",
    "הזז ימינה",
    "ממורכז לרוחב",
    "No tefillin box detected",
    "לא זוהתה תפילין",
)


class Server(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def write_v6(root):
    names = [
        "index.html",
        "sw.js",
        "app.js",
        "style.css",
        "detector.js",
        "camera.js",
        "manifest.webmanifest",
    ]
    for name in names:
        (root / name).write_bytes(check_output(["git", "-C", str(ROOT), "show", f"{V6}:{name}"]))
    for name in ["icons", "vendor"]:
        target = root / name
        if target.exists():
            continue
        copytree(ROOT / name, target)


def write_candidate(root):
    for name in ["index.html", "sw.js", "app.js", "style.css", "detector.js", "camera.js", "manifest.webmanifest"]:
        (root / name).write_bytes((ROOT / name).read_bytes())
    for name in ["icons", "vendor"]:
        target = root / name
        if not target.exists():
            copytree(ROOT / name, target)


def write_face_y4m(path, mark=None):
    width, height = 640, 480
    rgb = bytearray(width * height * 3)
    def put(x, y, color):
        if 0 <= x < width and 0 <= y < height:
            i = (y * width + x) * 3
            rgb[i:i+3] = bytes(color)
    for y in range(height):
        for x in range(width):
            put(x, y, (180, 180, 180))
            cx, cy = 320, 250
            if ((x - cx) / 110) ** 2 + ((y - cy) / 140) ** 2 <= 1:
                put(x, y, (224, 176, 142))
            if ((x - cx) / 118) ** 2 + ((y - (cy - 40)) / 120) ** 2 <= 1 and y < cy - 10:
                put(x, y, (50, 38, 32))
            for ex in (280, 360):
                if (x - ex) ** 2 + (y - 230) ** 2 <= 100:
                    put(x, y, (250, 250, 250))
                if (x - ex) ** 2 + (y - 230) ** 2 <= 16:
                    put(x, y, (20, 20, 20))
            if abs(x - 320) < 6 and 245 < y < 275:
                put(x, y, (190, 130, 110))
            if ((x - 320) / 28) ** 2 + ((y - 300) / 10) ** 2 <= 1:
                put(x, y, (150, 70, 70))
            if mark == "box" and 292 <= x <= 348 and 118 <= y <= 174:
                put(x, y, (18, 18, 18))
            if mark == "oval" and ((x - 320) / 30) ** 2 + ((y - 146) / 20) ** 2 <= 1:
                put(x, y, (18, 18, 18))
    y_plane = bytearray(width * height)
    u_plane = bytearray((width // 2) * (height // 2))
    v_plane = bytearray((width // 2) * (height // 2))
    for y in range(height):
        for x in range(width):
            i = (y * width + x) * 3
            r, g, b = rgb[i], rgb[i + 1], rgb[i + 2]
            y_plane[y * width + x] = max(0, min(255, int(0.257 * r + 0.504 * g + 0.098 * b + 16)))
            if x % 2 == 0 and y % 2 == 0:
                ui = (y // 2) * (width // 2) + (x // 2)
                u_plane[ui] = max(0, min(255, int(-0.148 * r - 0.291 * g + 0.439 * b + 128)))
                v_plane[ui] = max(0, min(255, int(0.439 * r - 0.368 * g - 0.071 * b + 128)))
    frame = b"FRAME\n" + y_plane + u_plane + v_plane
    path.write_bytes(b"YUV4MPEG2 W640 H480 F10:1 Ip A1:1 C420\n" + frame * 8)


def cache_version(page):
    return page.evaluate("""async () => {
        const keys = await caches.keys();
        return keys.map(key => key.split(':').pop()).sort();
    }""")


def canvas_ink(page):
    return page.evaluate("""() => {
        const guide = document.querySelector('#guide');
        const data = guide.getContext('2d').getImageData(0, 0, guide.width, guide.height).data;
        let ink = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i] > 20) ink++;
        return ink;
    }""")


def assert_no_guidance_copy(page):
    text = page.inner_text("body")
    for phrase in FORBIDDEN:
        assert phrase not in text, phrase
    html = page.content()
    assert "data-state=\"aligned\"" not in html
    assert "#76ffae" not in html
    assert "הזז" not in html


def upgrade(browser, url, root):
    write_v6(root)
    context = browser.new_context(viewport={"width": 360, "height": 780}, is_mobile=True)
    page = context.new_page()
    page.goto(url)
    page.wait_for_selector('#offline[data-state="ready"]')
    assert cache_version(page) == ["6"], cache_version(page)
    write_candidate(root)
    page.evaluate("""async () => {
        await fetch('./sw.js', {cache: 'reload'});
        const reg = await navigator.serviceWorker.getRegistration();
        await reg.update();
    }""")
    page.wait_for_function("""async () => (await caches.keys()).some(key => key.endsWith(':14'))""", timeout=20000)
    context.close()

    context = browser.new_context(viewport={"width": 360, "height": 780}, is_mobile=True)
    page = context.new_page()
    page.goto(url)
    page.wait_for_selector('#offline[data-state="ready"]')
    versions = cache_version(page)
    assert versions == ["14"], versions
    context.set_offline(True)
    assert page.goto(url).from_service_worker
    page.locator("#camera").click()
    page.wait_for_selector("#readout[data-state=face]", timeout=20000)
    page.locator("#camera").click()
    page.wait_for_selector("#readout[data-state=off]")
    context.close()
    print("cache upgrade 6 -> 14 passed offline Start camera")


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
    assert cache_version(page) == ["14"], cache_version(page)
    assert_no_guidance_copy(page)
    page.locator("#placement summary").click()
    placement = page.locator("#placement").inner_text()
    assert "לא מאומתת" in placement and "unverified" in placement
    page.locator("#placement summary").click()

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
    page.set_viewport_size({"width": 360, "height": 780})

    # Actual Start Camera entry with the bundled model. Fake device video has no face.
    camera = page.locator("#camera")
    camera.click()
    page.wait_for_selector("#readout[data-state=face]", timeout=20000)
    assert canvas_ink(page) == 0
    page.evaluate("document.querySelector('video').pause()")
    page.wait_for_selector("#readout[data-state=stalled]", timeout=3000)
    assert canvas_ink(page) == 0
    page.evaluate("document.querySelector('video').play()")
    page.wait_for_selector("#readout[data-state=face]")
    camera.click()
    page.wait_for_selector("#readout[data-state=off]")
    assert canvas_ink(page) == 0
    assert camera.get_attribute("aria-pressed") == "false"

    # Feed the real crop transform rotated frames with known landmark positions.
    report = page.evaluate("""async () => {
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
        const counts = {
          positives: 0, positiveOutlines: 0, negatives: 0, negativeOutlines: 0,
          eyesWithoutBox: 0, guidancePixels: 0, arrows: 0, cleared: 0
        };
        const ink = () => {
          const data = overlay.getImageData(0, 0, 640, 480).data;
          let n = 0, green = 0, yellow = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i+3] < 20) continue;
            n++;
            if (data[i+1] > data[i] + 30 && data[i+1] > 140) green++;
            if (data[i] > 180 && data[i+1] > 160 && data[i+2] < 140) yellow++;
          }
          counts.guidancePixels += green + yellow;
          return n;
        };
        const paintFace = (angle, distance) => {
          ctx.resetTransform();
          ctx.fillStyle = '#bbb';
          ctx.fillRect(0, 0, 640, 480);
          ctx.translate(320, 300);
          ctx.rotate(angle);
          ctx.scale(distance, distance);
          const face = [];
          for (const [index, x] of [[468, -0.5], [473, 0.5]]) {
            const point = ctx.getTransform().transformPoint({x, y:0});
            face[index] = {x:point.x/640, y:point.y/480};
          }
          return face;
        };
        const run = (face) => {
          const history = [];
          return detect(frame, face, history, 0);
        };

        for (const angle of [-0.35, 0, 0.35]) {
          for (const [distance, strap] of [[60, false], [112, false], [92, true]]) {
            for (const offset of [-0.17, 0, 0.17]) {
              counts.positives++;
              const face = paintFace(angle, distance);
              ctx.fillStyle = '#191919';
              if (strap) ctx.fillRect(-1.5, -1.44, 3, 0.08);
              const side = strap ? 0.65 : 0.36;
              ctx.fillRect(offset-side/2, -1.37-side/2, side, side);
              const {tracking, state} = run(face);
              if (['aligned','left','right'].includes(state)) throw Error('Guidance state '+state);
              draw(tracking, state);
              if (!tracking) throw Error('Missing eyes on synthetic face');
              overlay.setTransform(tracking.u.x, tracking.u.y, tracking.v.x, tracking.v.y, tracking.m.x, tracking.m.y);
              const eyePoint = overlay.getTransform().transformPoint({x:0, y:0});
              const eye = overlay.getImageData(Math.floor(eyePoint.x), Math.floor(eyePoint.y), 1, 1).data;
              if (eye[3] < 95) throw Error('Missing eye midpoint');
              if (!tracking.box) continue;
              counts.positiveOutlines++;
              if (state !== 'unverified') throw Error('Candidate was not labeled unverified');
              const box = tracking.box;
              const pixel = (x,y) => {
                const p = overlay.getTransform().transformPoint({x:box.x+x, y:box.y+y});
                return overlay.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data;
              };
              overlay.setTransform(tracking.u.x, tracking.u.y, tracking.v.x, tracking.v.y, tracking.m.x, tracking.m.y);
              const radius = Math.max(2.5, Math.min(6, distance * 0.032));
              const padding = Math.max(radius, Math.min(box.width, box.height)*0.17);
              const w = box.width/2 + padding, h = box.height/2 + padding;
              let edge = 0, gaps = 0;
              for (let t = -w; t <= w; t += 1) {
                const sample = pixel(t, -h);
                if (sample[3] > 40) edge++;
                else gaps++;
                if (sample[3] > 40 && sample[1] > sample[0] + 30) throw Error('Green outline');
              }
              if (edge < 3) throw Error('Missing dashed outline');
              if (gaps < 1) throw Error('Outline was not dashed');
              for (const x of [-0.3, 0, 0.3]) {
                if (pixel(x * box.width, 0)[3]) throw Error('Obscured box');
              }
              const arrowX = -Math.sign(offset || 1) * (w + 3 * radius);
              if (offset && pixel(arrowX, 0)[3] > 40) {
                counts.arrows++;
                throw Error('Arrow still drawn');
              }
            }
          }
        }

        const negatives = [];
        const addNeg = (name, painter) => negatives.push([name, painter]);
        addNeg('blank', () => {});
        addNeg('oval', () => { ctx.beginPath(); ctx.fillStyle = '#191919'; ctx.ellipse(0, -1.37, 0.22, 0.14, 0, 0, Math.PI*2); ctx.fill(); });
        addNeg('offset-oval', () => { ctx.beginPath(); ctx.fillStyle = '#191919'; ctx.ellipse(0.18, -1.37, 0.22, 0.14, 0, 0, Math.PI*2); ctx.fill(); });
        addNeg('dome', () => { ctx.beginPath(); ctx.fillStyle = '#191919'; ctx.ellipse(0, -1.28, 0.24, 0.22, 0, Math.PI, 0); ctx.lineTo(0.24, -1.28); ctx.closePath(); ctx.fill(); });
        addNeg('hair', () => {
          ctx.fillStyle = '#191919';
          for (let i = -4; i <= 4; i++) ctx.fillRect(i*0.06 - 0.01, -1.7, 0.025, 0.7);
        });
        addNeg('strap', () => { ctx.fillStyle = '#191919'; ctx.fillRect(-0.03, -1.8, 0.06, 1.1); });
        addNeg('competing', () => {
          ctx.fillStyle = '#191919';
          ctx.fillRect(-0.38, -1.5, 0.28, 0.28);
          ctx.fillRect(0.12, -1.48, 0.26, 0.26);
        });
        addNeg('offset-box-with-oval', () => {
          ctx.fillStyle = '#191919';
          ctx.fillRect(-0.34, -1.52, 0.3, 0.3);
          ctx.beginPath();
          ctx.ellipse(0.22, -1.35, 0.16, 0.12, 0, 0, Math.PI*2);
          ctx.fill();
        });

        const negativeHits = [];
        for (const angle of [0, 0.2]) {
          for (const [name, painter] of negatives) {
            counts.negatives++;
            const face = paintFace(angle, 92);
            painter();
            const {tracking, state} = run(face);
            if (['aligned','left','right'].includes(state)) throw Error('Guidance on '+name);
            draw(tracking, state);
            if (!tracking) throw Error('Eyes missing on '+name);
            counts.eyesWithoutBox += tracking.box ? 0 : 1;
            if (tracking.box) {
              counts.negativeOutlines++;
              negativeHits.push(name+'@'+angle);
              if (state !== 'unverified') throw Error('Negative outline not unverified');
            }
          }
        }

        // Face loss and missing tracking clear the overlay.
        const face = paintFace(0, 92);
        ctx.fillStyle = '#191919';
        ctx.fillRect(-0.18, -1.55, 0.36, 0.36);
        const live = run(face);
        draw(live.tracking, live.state);
        if (ink() < 10) throw Error('Expected overlay before loss');
        const lost = run([]);
        draw(lost.tracking, lost.state);
        if (ink() !== 0) throw Error('Face loss left overlay');
        counts.cleared++;
        draw(null, 'stalled');
        if (ink() !== 0) throw Error('Stale clear failed');
        counts.cleared++;
        draw(null, 'off');
        if (ink() !== 0) throw Error('Stop clear failed');
        counts.cleared++;
        if (counts.guidancePixels) throw Error('Guidance colors present');
        return {counts, negativeHits};
    }""")
    counts = report["counts"]
    assert counts["positives"] == 27, counts
    assert counts["guidancePixels"] == 0, counts
    assert counts["arrows"] == 0, counts
    assert counts["cleared"] == 3, counts
    print(
        engine,
        "synthetics",
        f"positives outlined {counts['positiveOutlines']}/{counts['positives']};",
        f"negatives outlined {counts['negativeOutlines']}/{counts['negatives']};",
        f"eyes without box {counts['eyesWithoutBox']}/{counts['negatives']}",
    )
    if report["negativeHits"]:
        print(engine, "negative outlines:", ", ".join(report["negativeHits"]))

    camera.click()
    page.wait_for_selector("#readout[data-state=face]", timeout=20000)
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
    assert canvas_ink(page) == 0
    camera.click()
    page.wait_for_selector("#readout[data-state=face]", timeout=20000)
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
    assert "זיהוי אוטומטי" in params["text"][0]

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
    print(engine, "passed Start camera, offline inference, background, restart, sharing, late grant and denial")
    context.close()


def live_face(pw, url, fallback, y4m, label):
    browser = pw.chromium.launch(channel="chrome", args=[
        "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        f"--use-file-for-fake-video-capture={y4m}",
        "--enable-unsafe-swiftshader"])
    context = browser.new_context(viewport={"width": 360, "height": 780}, is_mobile=True)
    if fallback:
        context.add_init_script("""{
            const instantiate = WebAssembly.instantiate;
            WebAssembly.instantiate = (bytes, ...args) =>
                bytes instanceof Uint8Array && bytes.length < 64
                ? Promise.reject(new Error('SIMD unsupported')) : instantiate(bytes, ...args);
        }""")
    page = context.new_page()
    page.goto(url)
    page.wait_for_selector('#offline[data-state="ready"]')
    context.set_offline(True)
    assert page.goto(url).from_service_worker
    page.locator("#camera").click()
    page.wait_for_selector(
        '#readout[data-state="eyes"], #readout[data-state="unverified"], #readout[data-state="uncertain"], #readout[data-state="nobox"]',
        timeout=20000,
    )
    page.wait_for_timeout(800)
    info = page.evaluate("""() => {
        const guide = document.querySelector('#guide');
        const data = guide.getContext('2d').getImageData(0, 0, guide.width, guide.height).data;
        let ink = 0, green = 0, yellow = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i+3] < 20) continue;
          ink++;
          if (data[i+1] > data[i] + 30 && data[i+1] > 140) green++;
          if (data[i] > 180 && data[i+1] > 160 && data[i+2] < 140) yellow++;
        }
        return {
          state: document.querySelector('#readout').dataset.state,
          he: document.querySelector('#stateHe').textContent,
          en: document.querySelector('#stateEn').textContent,
          ink, green, yellow
        };
    }""")
    engine = "vision_wasm_nosimd_internal" if fallback else "vision_wasm_internal"
    assert info["ink"] > 20, info
    assert info["green"] == 0 and info["yellow"] == 0, info
    assert info["state"] not in {"aligned", "left", "right"}, info
    if info["state"] == "unverified":
        assert "לא מאומתת" in info["he"] and "Unverified" in info["en"], info
    page.evaluate("document.querySelector('video').pause()")
    page.wait_for_selector("#readout[data-state=stalled]", timeout=3000)
    assert canvas_ink(page) == 0
    page.evaluate("document.querySelector('video').play()")
    page.wait_for_selector(
        '#readout[data-state="eyes"], #readout[data-state="unverified"], #readout[data-state="uncertain"], #readout[data-state="nobox"]',
        timeout=5000,
    )
    page.locator("#camera").click()
    page.wait_for_selector("#readout[data-state=off]")
    assert canvas_ink(page) == 0
    print(engine, "live Start camera", label, info["state"], f"ink {info['ink']}")
    context.close()
    browser.close()
    return info["state"]


def main():
    with TemporaryDirectory() as temp, sync_playwright() as pw:
        root = Path(temp) / "app"
        root.mkdir()
        handler = partial(Server, directory=temp)
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            url = f"http://127.0.0.1:{server.server_port}/app/"
            browser = pw.chromium.launch(channel="chrome", args=[
                "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
                "--enable-unsafe-swiftshader"])
            try:
                upgrade(browser, url, root)
                write_candidate(root)
                exercise(browser, url, False)
                faces = Path(temp) / "faces"
                faces.mkdir()
                write_face_y4m(faces / "plain.y4m")
                write_face_y4m(faces / "box.y4m", "box")
                write_face_y4m(faces / "oval.y4m", "oval")
                live_counts = {"plain": [], "box": [], "oval": []}
                for fallback in (False, True):
                    if fallback:
                        worker = root/"sw.js"
                        text = worker.read_text()
                        if not text.startswith("WebAssembly.validate"):
                            worker.write_text("WebAssembly.validate = () => false;\n"+text)
                        exercise(browser, url, True)
                    for label in ("plain", "box", "oval"):
                        state = live_face(pw, url, fallback, faces / f"{label}.y4m", label)
                        live_counts[label].append(state)
                print("live Start camera states", live_counts)
            finally:
                browser.close()
                server.shutdown()


if __name__ == "__main__":
    main()
