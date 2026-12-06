"""GET /video/<name>: whole file and byte ranges (the player in a tab needs them to jump around)."""
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import clip_helper as ch  # noqa: E402

DATA = bytes(range(256)) * 600


class VideoTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        with open(os.path.join(tmp.name, "KLIPS_a.mp4"), "wb") as f:
            f.write(DATA)
        server = ThreadingHTTPServer(("127.0.0.1", 0), ch.ClipHTTPHandler)
        port = server.server_address[1]
        for p in (mock.patch.object(ch, "KLIPS_DIR", tmp.name), mock.patch.object(ch, "PORT", port)):
            p.start()
            self.addCleanup(p.stop)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.url = f"http://127.0.0.1:{port}/video/KLIPS_a.mp4"

    def get(self, rng=None):
        req = urllib.request.Request(self.url, headers={"Range": rng} if rng else {})
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.status, r.headers.get("Content-Range"), r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get("Content-Range"), b""

    def test_whole_file(self):
        self.assertEqual(self.get(), (200, None, DATA))

    def test_ranges(self):
        n = len(DATA)
        self.assertEqual(self.get("bytes=0-"), (206, f"bytes 0-{n - 1}/{n}", DATA))
        self.assertEqual(self.get("bytes=100-70000"), (206, f"bytes 100-70000/{n}", DATA[100:70001]))
        self.assertEqual(self.get("bytes=-10"), (206, f"bytes {n - 10}-{n - 1}/{n}", DATA[-10:]))
        self.assertEqual(self.get(f"bytes={n}-"), (416, f"bytes */{n}", b""))
        self.assertEqual(self.get("bytes=junk")[0], 200)


if __name__ == "__main__":
    unittest.main()