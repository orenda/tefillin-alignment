"""Offline model, camera lifecycle and sharing checks. Only synthetic video is used."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import copytree
from tempfile import TemporaryDirectory
from threading import Thread
from time import sleep
from urllib.parse import parse_qs, quote, urlsplit
from urllib.request import Request, urlopen

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = "https://orenda.github.io/tefillin-alignment/"
# Public Commons still already listed in handoff/evidence/photos.json (id 40).
PUBLIC_FACE = (
    "https://commons.wikimedia.org/wiki/Special:FilePath/"
    + quote("הרב_אריאל_פרג'ון_בשיחה_בישיבת_תורת_החיים.jpg")
    + "?width=640"
)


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
    assert cache_name.endswith(":9"), cache_name
    assets = page.evaluate("""async () => {
        const cache = await caches.open((await caches.keys())[0]);
        return (await cache.keys()).map(r => r.url.split('/').pop());
    }""")
    engine = "vision_wasm_nosimd_internal" if fallback else "vision_wasm_internal"
    assert sorted(a for a in assets if a.startswith("vision_wasm")) == [engine+".js", engine+".wasm"]
    assert "face_landmarker.task" in assets

    scan_overlay(page, url, fallback)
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
    for width in (320, 390, 430, 1280):
        page.set_viewport_size({"width": width, "height": 820 if width < 500 else 800})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.set_viewport_size({"width": 360, "height": 780})
    guide.locator("summary").click()
    assert page.locator("#tap").count() == 0
    html = page.content()
    assert "slowly turn your head a little left and right" in html
    assert "סובבו לאט את הראש מעט ימינה ושמאלה" in html
    app_js = page.evaluate("fetch('./app.js').then(r => r.text())")
    assert "Slowly turn your head a little left and right" in app_js
    assert "Face front and hold still for centering" in app_js
    assert "Can't identify the box" in app_js
    # Feed the real crop transform rotated frames with known landmark positions.
    flow = page.evaluate("""async () => {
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
        const readout = document.querySelector('#readout');
        const copy = {
          scan: ["סובבו לאט את הראש מעט ימינה ושמאלה — בלי להזיז את התפילין", "Slowly turn your head a little left and right — don't move the tefillin"],
          front: ["חזרו להביט ישר והחזיקו את הראש יציב למרכוז", "Face front and hold still for centering"],
        };
        function show(state) {
          readout.dataset.state = state;
        }
        function faceAt(yaw, distance, roll=0) {
          const face = [];
          const cx = 320, cy = 300;
          const c = Math.cos(yaw), s = Math.sin(yaw);
          const proj = (fx, fy, fz) => {
            const X = fx * c + fz * s;
            const Z = -fx * s + fz * c;
            const xr = X * Math.cos(roll) - fy * Math.sin(roll);
            const yr = X * Math.sin(roll) + fy * Math.cos(roll);
            return {x: cx + xr, y: cy + yr, z: Z};
          };
          const put = (i, p) => { face[i] = {x: p.x/640, y: p.y/480, z: -p.z/640}; };
          const left = proj(-distance/2, 0, 0);
          const right = proj(distance/2, 0, 0);
          put(33, {x:left.x-4, y:left.y, z:left.z});
          put(133, {x:left.x+4, y:left.y, z:left.z});
          put(362, {x:right.x-4, y:right.y, z:right.z});
          put(263, {x:right.x+4, y:right.y, z:right.z});
          put(1, proj(0, 28, 22));
          put(10, proj(0, -70, 4));
          return {face, proj};
        }
        function paint({yaw, distance, roll=0, offset=0, strap=false, h=0.48, missing=false}) {
          ctx.resetTransform();
          ctx.fillStyle = '#bbb';
          ctx.fillRect(0, 0, 640, 480);
          const {face, proj} = faceAt(yaw, distance, roll);
          if (!missing) {
            const side = strap ? 0.65 : 0.36;
            // Protrusion is applied once, in the 3D projection. Crop x then
            // shifts by about h tan(yaw) after eye-frame normalization.
            const center = proj(offset * distance, -1.37 * distance, h * distance);
            ctx.fillStyle = '#191919';
            if (strap) {
              const a = proj(-1.5 * distance, -1.44 * distance, 0);
              ctx.fillRect(a.x, a.y, 3 * distance, 0.08 * distance);
            }
            ctx.fillRect(center.x - side*distance/2, center.y - side*distance/2, side*distance, side*distance);
          }
          return face;
        }
        const history = [];
        const scanStates = [];
        let t = 0;
        for (let i = 0; i < 3; i++) {
          const face = paint({yaw: 0, distance: 92, offset: 0});
          const {state} = detect(frame, face, history, t);
          scanStates.push(state);
          show(state);
          if (['left','right','aligned'].includes(state)) throw Error('Guidance during static scan');
          t += 100;
        }
        if (scanStates.some(state => state !== 'scan')) throw Error('Expected scan, got ' + scanStates);
        const turn = [];
        for (let deg = -12; deg <= 12; deg += 3) {
          const yaw = deg * Math.PI / 180;
          const face = paint({yaw, distance: 92, offset: 0});
          const {state} = detect(frame, face, history, t);
          turn.push(state);
          if (['left','right','aligned'].includes(state)) throw Error('Guidance during head turn');
          t += 100;
        }
        if (!turn.some(state => state === 'front' || state === 'locked')) throw Error('Did not lock after head turn: ' + turn);
        const locked = [];
        const directions = [];
        for (const offset of [-0.17, 0, 0.17]) {
          let last;
          const start = offset === -0.17 ? 0 : offset === 0 ? -0.17 : 0;
          for (const step of [start + (offset-start)/2, offset, offset, offset]) {
            const face = paint({yaw: 0, distance: 92, offset: step, strap: false});
            last = detect(frame, face, history, t);
            t += 100;
          }
          locked.push(last.state);
          directions.push(last.state);
          draw(last.tracking, last.state);
          const box = last.tracking.box;
          const pixel = (x,y) => {
            const p = overlay.getTransform().transformPoint({x:box.x+x, y:box.y+y});
            return overlay.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data;
          };
          const radius = Math.max(2.5, Math.min(6, 92 * 0.032));
          const padding = Math.max(radius, Math.min(box.width, box.height)*0.17);
          const w = box.width/2 + padding, h = box.height/2 + padding;
          for (const [x,y] of [[w,0],[-w,0],[0,h],[0,-h]]) {
            const [r,g,b,a] = pixel(x,y);
            if (a < 95 || (last.state === 'aligned' ? g <= r : r <= g)) throw Error('Missing outline ' + last.state);
          }
          if (offset && !pixel(-Math.sign(offset)*(w+3*radius),0)[3]) throw Error('Wrong arrow');
        }
        const lostFace = paint({yaw: 0, distance: 92, missing: true});
        const lost = detect(frame, lostFace, history, t);
        t += 100;
        if (['left','right','aligned'].includes(lost.state)) throw Error('Guidance after loss');
        detect.reset(history);
        history.length = 0;
        const retry = [];
        for (let deg = -12; deg <= 12; deg += 3) {
          const yaw = deg * Math.PI / 180;
          retry.push(detect(frame, paint({yaw, distance: 92}), history, t).state);
          t += 100;
        }
        let relock;
        for (let i = 0; i < 3; i++) {
          relock = detect(frame, paint({yaw: 0, distance: 92}), history, t);
          t += 100;
        }
        return {scanStates, turn, directions, lost: lost.state, retry, relock: relock.state, debug: detect.debug};
    }""")
    assert flow["scanStates"] == ["scan", "scan", "scan"], flow
    assert all(state not in ("left", "right", "aligned") for state in flow["turn"]), flow
    assert flow["directions"] == ["left", "aligned", "right"], flow
    assert flow["lost"] in ("face", "scan"), flow
    assert flow["relock"] in ("aligned", "uncertain", "front"), flow

    regressions = page.evaluate("""async () => {
        const {createDetector, estimatePose} = await import('./detector.js');
        const detect = createDetector();
        const frame = document.createElement('canvas');
        frame.width = frame.videoWidth = 640;
        frame.height = frame.videoHeight = 480;
        const ctx = frame.getContext('2d');
        function faceAt(yaw, distance) {
          const face = [];
          const cx = 320, cy = 300;
          const c = Math.cos(yaw), s = Math.sin(yaw);
          const proj = (fx, fy, fz) => {
            const X = fx * c + fz * s;
            const Z = -fx * s + fz * c;
            return {x: cx + X, y: cy + fy, z: Z};
          };
          const put = (i, p) => { face[i] = {x: p.x/640, y: p.y/480, z: -p.z/640}; };
          const left = proj(-distance/2, 0, 0);
          const right = proj(distance/2, 0, 0);
          put(33, {x:left.x-4, y:left.y, z:left.z});
          put(133, {x:left.x+4, y:left.y, z:left.z});
          put(362, {x:right.x-4, y:right.y, z:right.z});
          put(263, {x:right.x+4, y:right.y, z:right.z});
          put(1, proj(0, 28, 22));
          put(10, proj(0, -70, 4));
          return {face, proj};
        }
        function paint({yaw=0, distance=92, offset=0, h=0.48, kind='box', bg='#bbb'}) {
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, 640, 480);
          const {face, proj} = faceAt(yaw, distance);
          const center = proj(offset * distance, -1.37 * distance, h * distance);
          ctx.fillStyle = '#191919';
          if (kind === 'oval') {
            ctx.beginPath();
            ctx.ellipse(center.x, center.y, 0.18*distance, 0.18*distance, 0, 0, Math.PI*2);
            ctx.fill();
          } else if (kind === 'small') {
            const side = 0.20;
            ctx.fillRect(center.x - side*distance/2, center.y - side*distance/2, side*distance, side*distance);
          } else {
            const side = 0.36;
            ctx.fillRect(center.x - side*distance/2, center.y - side*distance/2, side*distance, side*distance);
          }
          return face;
        }
        function sweep(history, t, h) {
          const states = [];
          for (let i = 0; i < 3; i++) {
            states.push(detect(frame, paint({h}), history, t).state);
            t += 100;
          }
          for (let deg = -12; deg <= 12; deg += 3) {
            states.push(detect(frame, paint({yaw: deg*Math.PI/180, h}), history, t).state);
            t += 100;
          }
          return {states, t};
        }
        const guided = (states) => states.filter(s => s === 'left' || s === 'right' || s === 'aligned');

        // Sign check on MediaPipe-style landmarks.
        const turned = faceAt(12*Math.PI/180, 92);
        const pose = estimatePose(turned.face, 640, 480);
        if (!(turned.face[1].z < turned.face[33].z && turned.face[1].z < turned.face[263].z)) {
          throw Error('MediaPipe z convention broken');
        }
        if (Math.sign(pose.yaw) !== Math.sign(pose.noseOffset)) throw Error('yaw/nose sign mismatch');

        let history = [];
        let t = 0;
        let run = sweep(history, t, 0.48);
        t = run.t;
        const dirs = [];
        for (const offset of [-0.12, 0, 0.12]) {
          let last;
          for (let i = 0; i < 3; i++) {
            last = detect(frame, paint({offset, h: 0.48}), history, t);
            t += 100;
          }
          dirs.push(last.state);
        }
        if (dirs.join() !== 'left,aligned,right') throw Error('protruding guidance ' + dirs);

        detect.reset(history);
        history = [];
        t = 0;
        run = sweep(history, t, -0.48);
        const recessed = run.states.concat([0,1,2].map(i => detect(frame, paint({h:-0.48}), history, run.t + i*100).state));
        if (recessed.some(s => s === 'left' || s === 'right' || s === 'aligned' || s === 'locked' || s === 'front')) {
          throw Error('recessed square locked or guided: ' + recessed);
        }

        async function replaceAfterLock(kind, delta) {
          detect.reset([]);
          const hist = [];
          let now = 0;
          const locked = sweep(hist, now, 0.48);
          now = locked.t;
          for (let i = 0; i < 3; i++) {
            detect(frame, paint({h:0.48}), hist, now);
            now += 100;
          }
          const after = [];
          for (let i = 0; i < 5; i++) {
            after.push(detect(frame, paint({offset: delta, h: 0.02, kind}), hist, now).state);
            now += 100;
          }
          if (guided(after).length) throw Error(kind + ' replacement guided at ' + delta + ': ' + after);
          if (after.some(s => s === 'locked' || s === 'front' || s === 'aligned' || s === 'left' || s === 'right')) {
            throw Error(kind + ' replacement kept lock at ' + delta + ': ' + after);
          }
          return after;
        }
        const replacements = {
          oval02: await replaceAfterLock('oval', 0.2),
          oval03: await replaceAfterLock('oval', 0.3),
          small02: await replaceAfterLock('small', 0.2),
          small03: await replaceAfterLock('small', 0.3),
        };

        detect.reset([]);
        history = [];
        t = 0;
        run = sweep(history, t, 0.48);
        t = run.t;
        const continuity = [];
        for (const frameSpec of [
          {yaw: 0.03, distance: 92, h: 0.48},
          {yaw: -0.03, distance: 94, h: 0.48},
          {yaw: 0, distance: 90, h: 0.48},
          {yaw: 0.02, distance: 92, h: 0.48},
        ]) {
          continuity.push(detect(frame, paint(frameSpec), history, t).state);
          t += 100;
        }
        if (continuity.some(s => s === 'scan' || s === 'face' || s === 'unidentified')) {
          throw Error('lost lock during small pose/scale change: ' + continuity);
        }
        return {dirs, recessed, replacements, continuity, yaw: pose.yaw, noseOffset: pose.noseOffset};
    }""")
    assert regressions["dirs"] == ["left", "aligned", "right"], regressions
    assert all(state not in ("left", "right", "aligned", "locked", "front") for state in regressions["recessed"]), regressions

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
        if (!width || !height) return {state, painted: 0, green: 0, yellow: 0, bw: 0, bh: 0};
        const data = guide.getContext('2d').getImageData(0, 0, width, height).data;
        let painted = 0, green = 0, yellow = 0;
        let minx = width, miny = height, maxx = -1, maxy = -1;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            const r = data[i], g = data[i+1], b = data[i+2], a = data[i+3];
            if (a <= 20) continue;
            painted++;
            if (x < minx) minx = x;
            if (y < miny) miny = y;
            if (x > maxx) maxx = x;
            if (y > maxy) maxy = y;
            if (g > 200 && r < 180 && b > 140 && g > r + 30) green++;
            if (r > 220 && g > 180 && b < 160 && r > b + 40) yellow++;
          }
        }
        return {
          state, painted, green, yellow,
          bw: maxx >= 0 ? maxx - minx + 1 : 0,
          bh: maxy >= 0 ? maxy - miny + 1 : 0,
        };
    }""")


def assert_scan_feedback(stats, label):
    assert stats["state"] in ("scan", "unidentified"), (label, stats)
    assert stats["painted"] > 0, (label, "missing eye-marker pixels", stats)
    assert stats["green"] == 0 and stats["yellow"] == 0, (label, "green or arrow pixels", stats)
    # Eye midpoint dot plus center line stay thin; a box outline is much wider.
    assert stats["bw"] <= 18 and stats["bh"] >= 20, (label, "overlay is not the eye line", stats)


def feed_face(page, kind):
    page.evaluate("""async (kind) => {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 480;
        const ctx = canvas.getContext('2d');
        let img = null;
        if (kind === 'public') {
          const blob = await fetch('./public-face.jpg').then((response) => {
            if (!response.ok) throw Error('public face missing');
            return response.blob();
          });
          img = await createImageBitmap(blob);
        }
        const paint = () => {
          if (img) {
            ctx.fillStyle = '#777';
            ctx.fillRect(0, 0, 640, 480);
            const scale = Math.min(640 / img.width, 480 / img.height);
            const w = img.width * scale, h = img.height * scale;
            ctx.drawImage(img, (640 - w) / 2, (480 - h) / 2, w, h);
            return;
          }
          // Minimal synthetic face the bundled landmarker accepts. The gray
          // rectangle paint used by the detector tests is not a face.
          ctx.fillStyle = '#bbb';
          ctx.fillRect(0, 0, 640, 480);
          ctx.fillStyle = '#d2b48c';
          ctx.beginPath();
          ctx.ellipse(320, 260, 90, 120, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#222';
          ctx.beginPath();
          ctx.arc(290, 240, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(350, 240, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillRect(287, 168, 66, 28);
        };
        paint();
        const stream = canvas.captureStream(12);
        window.__scanFeed = {stream, timer: setInterval(paint, 80)};
        navigator.mediaDevices.getUserMedia = async () => stream;
    }""", kind)


def scan_overlay(page, url, fallback):
    engine = "vision_wasm_nosimd_internal" if fallback else "vision_wasm_internal"
    for kind in ("synthetic", "public"):
        page.goto(url)
        page.wait_for_selector('#offline[data-state="ready"]')
        feed_face(page, kind)
        page.locator("#camera").click()
        page.wait_for_selector('#readout[data-state="scan"]', timeout=15000)
        page.wait_for_timeout(300)
        scan = overlay_stats(page)
        assert_scan_feedback(scan, f"{engine} {kind} scan")
        page.wait_for_selector('#readout[data-state="unidentified"]', timeout=15000)
        unidentified = overlay_stats(page)
        assert_scan_feedback(unidentified, f"{engine} {kind} unidentified")
        page.locator("#camera").click()
        page.evaluate("""() => {
            const feed = window.__scanFeed;
            if (feed) {
              clearInterval(feed.timer);
              feed.stream.getTracks().forEach(track => track.stop());
            }
        }""")
        print(engine, kind, "scan overlay", scan, "unidentified overlay", unidentified)


def upgrade_cache(browser, root, url):
    worker = root / "sw.js"
    current = worker.read_text()
    worker.write_text(current.replace("const VERSION = '9';", "const VERSION = '8';", 1))
    context = browser.new_context()
    page = context.new_page()
    page.goto(url)
    page.wait_for_selector('#offline[data-state="ready"]')
    assert page.evaluate("caches.keys().then(keys => keys[0])").endswith(":8")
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
    assert any(name.endswith(":9") for name in names), names
    assert not any(name.endswith(":8") for name in names), names
    context.close()
    print("service worker upgraded cache 8 -> 9")


def main():
    with TemporaryDirectory() as temp, sync_playwright() as pw:
        root = Path(temp) / "app"
        root.mkdir()
        for name in ["index.html","sw.js","app.js","style.css","detector.js","camera.js","manifest.webmanifest"]:
            (root/name).write_bytes((ROOT/name).read_bytes())
        for name in ["icons", "vendor"]:
            copytree(ROOT/name, root/name)
        face = root / "public-face.jpg"
        request = Request(PUBLIC_FACE, headers={"User-Agent": "tefillin-alignment-tests/1.0"})
        last_error = None
        for _ in range(4):
            try:
                with urlopen(request, timeout=60) as response:
                    data = response.read()
                if data[:3] != b"\xff\xd8\xff":
                    raise ValueError("public face download was not a JPEG")
                face.write_bytes(data)
                last_error = None
                break
            except Exception as error:
                last_error = error
                sleep(2)
        if last_error:
            raise last_error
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
