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

    context.set_offline(True)
    assert page.goto(url+"?private=1#ignore").from_service_worker
    # Feed the real crop transform rotated frames with known landmark positions.
    directions = page.evaluate("""async () => {
        const {createDetector} = await import('./detector.js');
        const detect = createDetector();
        const frame = document.createElement('canvas');
        frame.width = frame.videoWidth = 640;
        frame.height = frame.videoHeight = 480;
        const ctx = frame.getContext('2d');
        const results = [];
        for (const angle of [-0.35, 0, 0.35]) {
          for (const distance of [60, 112]) {
            for (const offset of [-0.17, 0, 0.17]) {
              ctx.resetTransform();
              ctx.fillStyle = '#bbb';
              ctx.fillRect(0, 0, 640, 480);
              ctx.translate(320, 300);
              ctx.rotate(angle);
              ctx.scale(distance, distance);
              ctx.fillStyle = '#191919';
              ctx.fillRect(offset-0.18, -1.55, 0.36, 0.36);
              const face = [];
              for (const [index, x] of [[468, -0.5], [473, 0.5]]) {
                const point = ctx.getTransform().transformPoint({x, y:0});
                face[index] = {x:point.x/640, y:point.y/480};
              }
              const history = [];
              const frames = [0,100,200].map(t => detect(frame,face,history,t));
              results.push(frames[2].state);
            }
          }
        }
        return results;
    }""")
    assert directions == ["left", "aligned", "right"] * 6, directions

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
