"""Compare two local detector modules on the same moving frames and landmarks."""
import argparse
import base64
import hashlib
import json
import subprocess
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright
from clips import tests, offsets

HERE = Path(__file__).resolve().parent
APP = HERE.parent / "app"


class Server(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def frames(path, start, count, hz):
    cmd = ["ffmpeg", "-loglevel", "error", "-ss", str(start), "-i", str(path),
           "-an", "-vf", f"fps={hz}:round=up", "-frames:v", str(count),
           "-c:v", "png", "-compression_level", "1", "-f", "image2pipe", "-"]
    end = b"IEND\xaeB\x60\x82"
    stream = subprocess.check_output(cmd)
    parts = stream.split(end)[:-1]
    if len(parts) != count:
        raise ValueError(f"Expected {count} frames from {path}, received {len(parts)}")
    return [base64.b64encode(part + end).decode() for part in parts]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("media", type=Path, help="Local directory with the named media files")
    parser.add_argument("out", type=Path, help="New output directory")
    parser.add_argument("clips", nargs="*", help="Clip IDs, defaults to all")
    parser.add_argument("--hz", type=int, choices=[10, 12], default=10)
    parser.add_argument("--candidate", type=Path, help="Pair V6 with this self-contained detector.js")
    args = parser.parse_args()
    ids = args.clips or list(tests)
    for key in ids:
        if key not in tests:
            parser.error(f"Unknown clip {key}")
        file = args.media / (tests[key][0] + ".mp4")
        if not file.is_file():
            parser.error(f"Missing {file}")
    modules = [HERE / "v5.js", APP / "detector.js"]
    if args.candidate:
        modules = [APP / "detector.js", args.candidate]
    code = {f"v{i}.js": p.read_bytes() for i, p in enumerate(modules, 5)}
    meta = {"hz": args.hz, "clips": ids, "detectors": [
        {"label": label, "sha256": hashlib.sha256(blob).hexdigest()}
        for label, blob in zip(["v6", "candidate"] if args.candidate else ["v5", "v6"], code.values())
    ]}
    args.out.mkdir(parents=True, exist_ok=False)
    handler = partial(Server, directory=str(APP))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as srv, sync_playwright() as pw:
        Thread(target=srv.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader"])
        meta["browser"] = browser.version
        (args.out / "run.json").write_text(json.dumps(meta, indent=2))
        context = browser.new_context(service_workers="block")
        base = f"http://127.0.0.1:{srv.server_port}/"
        def route(req):
            url = req.request.url
            if not url.startswith(base):
                return req.abort()
            name = url[len(base):]
            if name in code:
                return req.fulfill(body=code[name], content_type="text/javascript")
            if name == "camera.js":
                js = (APP / name).read_text() + "\nexport {loadModel};"
                return req.fulfill(body=js, content_type="text/javascript")
            req.continue_()
        context.route("**/*", route)
        page = context.new_page()
        page.goto(base)
        page.evaluate((HERE / "replay.js").read_text())
        for key in ids:
            n, t, e, crop, phase = tests[key]
            bits = frames(args.media / (n + ".mp4"), t - offsets.get(n, 0),
                          round((e - t) * args.hz), args.hz)
            page.evaluate("()=>start()")
            rows = []
            for k in range(0, len(bits), 12):
                rows.extend(page.evaluate("args=>batch(args)", [bits[k:k+12], args.hz, k, crop]))
            page.evaluate("()=>finish()")
            (args.out / (key + ".json")).write_text(json.dumps(rows))
            print(key, phase, len(rows), flush=True)
        browser.close()
        srv.shutdown()


if __name__ == "__main__":
    main()
