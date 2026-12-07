"""The add-on in a real Firefox against the real request check of the helper.

    python tools/firefox_e2e.py <extension folder> [<extension folder> ...]

Firefox sends no token (the signed .xpi can't hold one), so the helper must know the add-on by what
Firefox puts into the request. Web pages must stay locked out. Needs selenium and Firefox.
"""
import http.server
import json
import os
import queue
import shutil
import sys
import tempfile
import threading

from selenium import webdriver

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import clip_helper as ch  # noqa: E402

seen = []
steps = queue.Queue()


class Helper(ch.ClipHTTPHandler):
    """Everything is the real helper, except that an accepted /clip answers at once."""

    def note(self):
        if self.path.startswith(("/clip", "/open_folder")):
            seen.append((self.command, self.path.split("?")[0], dict(self.headers)))

    def do_OPTIONS(self):
        self.note()
        super().do_OPTIONS()

    def serve_get(self):
        self.note()
        if self.path.startswith(("/clip", "/open_folder")) and self.host_ok() and ch.privileged_request_ok(self.headers):
            self.send_response(200)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"success": True, "videoUrl": "http://127.0.0.1:48123/video/a.mp4",
                                         "filename": "a.mp4", "filePath": "/tmp/a.mp4"}).encode())
            return
        super().serve_get()


class Page(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(b"<!doctype html><title>page</title>")

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.send_response(204)
        self.end_headers()
        steps.put(body)


def serve(port, handler):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()


# Runs in the add-on's own background page, where the real clip request is made
DRIVER = """(async () => {
  const origins = ["http://127.0.0.1/*"];
  const step = async (name, fn) => {
    let answer;
    try { answer = await fn(); } catch (e) { answer = "error: " + e; }
    await fetch("http://127.0.0.1:48200/step", { method: "POST", mode: "no-cors", body: JSON.stringify([name, answer]) });
  };
  for (const name of ["allowed", "not allowed"]) {
    if (name === "not allowed") await step("remove", () => chrome.permissions.remove({ origins }));
    await step("permission", () => chrome.permissions.contains({ origins }));
    await step("clip, " + name, async () => (await resolveVideo("https://x.com/a/status/1", null, null, null, null, null, "mp4")));
    await step("open folder, " + name, async () => ({ success: (await fetch("http://127.0.0.1:48123/open_folder", { headers: { "X-KLIPS-Client": "1" } })).ok }));
  }
  await step("end", () => true);
})();"""
WEB = """const done = arguments[arguments.length - 1], url = "http://127.0.0.1:48123/clip?url=x", h = { "X-KLIPS-Client": "1" };
(async () => {
  for (const o of [{ headers: h }, { headers: h, mode: "no-cors" }, {}, { mode: "no-cors" }]) await fetch(url, o).catch(() => {});
  const f = document.createElement("iframe");
  f.sandbox = "allow-scripts";
  f.srcdoc = `<script>fetch("${url}", { headers: { "X-KLIPS-Client": "1" } }).catch(() => {})<\\/script>`;
  document.body.append(f);
  setTimeout(done, 3000);
})();"""


def show():
    for method, path, headers in seen:
        print("   ", method, path, {k: v for k, v in headers.items()
                                    if k.lower() in ("origin", "user-agent", "x-klips-client", "referer") or k.lower().startswith("sec-")})


def run(folder, version):
    failed = []
    with tempfile.TemporaryDirectory() as tmp, webdriver.Firefox(options=options(version)) as d:
        copy = os.path.join(tmp, "ext")
        shutil.copytree(folder, copy)
        with open(os.path.join(copy, "manifest.json"), encoding="utf-8") as f:
            manifest = json.load(f)
        manifest["background"]["scripts"].append("e2e-driver.js")
        with open(os.path.join(copy, "manifest.json"), "w", encoding="utf-8") as f:
            json.dump(manifest, f)
        with open(os.path.join(copy, "e2e-driver.js"), "w", encoding="utf-8") as f:
            f.write(DRIVER)
        print(f"== Firefox {d.capabilities['browserVersion']}, KLIPS {manifest['version']}", flush=True)
        seen.clear()
        d.install_addon(copy, temporary=True)
        while True:
            name, answer = steps.get(timeout=90)
            if name == "end":
                break
            if not name.startswith(("clip", "open")):
                print("--", name, answer)
                continue
            ok = isinstance(answer, dict) and answer.get("success") is True
            print("ok:" if ok else "FAILED:", name, json.dumps(answer)[:200])
            show()
            seen.clear()
            if not ok:
                failed.append(name)
        d.set_script_timeout(60)
        d.get("http://127.0.0.1:48200/")
        d.execute_async_script(WEB)
        through = [s for s in seen if s[0] == "GET" and ch.privileged_request_ok(s[2])]
        print("FAILED: a web page got through" if through else "ok: web pages are refused")
        show()
        if through or not seen:
            failed.append("web page")
    return failed


def options(version):
    opts = webdriver.FirefoxOptions()
    opts.add_argument("-headless")
    opts.browser_version = version
    return opts

if __name__ == "__main__":
    ch.HELPER_TOKEN = "secret"            # as on every installed KLIPS
    serve(ch.PORT, Helper)
    serve(48200, Page)
    problems = [p for version in ("stable", "esr") for folder in sys.argv[1:] for p in run(folder, version)]
    sys.exit(f"failed: {problems}" if problems else 0)