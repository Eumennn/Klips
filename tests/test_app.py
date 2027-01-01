"""The app window: /app, the /ui/* calls, who may use them, and the clip list."""
import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import clip_helper as ch  # noqa: E402

SAME = {"X-KLIPS-UI": "1", "Sec-Fetch-Site": "same-origin"}


@unittest.skipUnless(sys.platform == "win32", "the Windows clipboard")
class ClipboardBusyTest(unittest.TestCase):
    """Another program holding the clipboard: wait a moment, and never report a copy that did not happen.
    The clipboard calls are replaced, so the real clipboard is left alone."""

    def copy(self, opens, takes=1):
        user32 = ch.ctypes.windll.user32
        calls = {n: mock.Mock(return_value=1) for n in ("OpenClipboard", "EmptyClipboard", "SetClipboardData", "CloseClipboard")}
        calls["OpenClipboard"].side_effect = opens
        calls["SetClipboardData"].return_value = takes
        with tempfile.TemporaryDirectory() as d, mock.patch.multiple(user32, **calls), \
                mock.patch.object(ch.time, "sleep"), mock.patch.object(ch, "cleanup_temp_files"):
            path = os.path.join(d, "a.mp4")
            with open(path, "wb") as f:
                f.write(b"x")
            return ch.copy_file_to_windows_clipboard(path), calls

    def test_free_after_a_moment(self):
        ok, calls = self.copy([0, 0, 1])
        self.assertTrue(ok)
        self.assertEqual(calls["OpenClipboard"].call_count, 3)
        calls["CloseClipboard"].assert_called_once()

    def test_never_free(self):
        ok, calls = self.copy([0] * 50)
        self.assertFalse(ok)
        calls["SetClipboardData"].assert_not_called()

    def test_not_taken(self):
        ok, calls = self.copy([1], takes=0)
        self.assertFalse(ok)
        calls["CloseClipboard"].assert_called_once()


class AppTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.clips = os.path.join(tmp.name, "clips")
        os.makedirs(self.clips)
        server = ThreadingHTTPServer(("127.0.0.1", 0), ch.ClipHTTPHandler)
        self.port = server.server_address[1]
        patches = [
            mock.patch.object(ch, "KLIPS_DIR", self.clips),
            mock.patch.object(ch, "APP_DATA_DIR", os.path.join(tmp.name, "app-data")),
            mock.patch.object(ch, "PORT", self.port),
            mock.patch.object(ch, "FFMPEG_PATH", None),            # no pictures in tests
            mock.patch.object(ch, "copy_file_to_clipboard", lambda p: True),
            mock.patch.object(ch, "is_autostart_enabled", lambda: False),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

    def get(self, path, headers=None):
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.status, r.headers, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers, e.read()

    def clip(self, name="KLIPS_a.mp4", data=b"x" * 100):
        path = os.path.join(self.clips, name)
        with open(path, "wb") as f:
            f.write(data)
        return path

    def test_page_is_served_with_strict_headers(self):
        code, headers, body = self.get("/app")
        self.assertEqual(code, 200)
        self.assertIn(b"<title>KLIPS</title>", body)
        self.assertIn("frame-ancestors 'none'", headers["Content-Security-Policy"])
        self.assertEqual(headers["X-Frame-Options"], "DENY")
        self.assertIsNone(headers["Access-Control-Allow-Origin"])
        self.assertNotIn("unsafe-eval", headers["Content-Security-Policy"])
        _c, mac, _b = self.get("/app?window=mac")      # only the macOS window's page allows eval
        self.assertIn("'unsafe-eval'", mac["Content-Security-Policy"])
        self.assertIn("frame-ancestors 'none'", mac["Content-Security-Policy"])

    def test_only_the_page_itself_may_call(self):
        self.assertEqual(self.get("/ui/state", SAME)[0], 200)
        for headers in ({}, {"X-KLIPS-UI": "1"}, {"X-KLIPS-UI": "1", "Sec-Fetch-Site": "cross-site"},
                        {**SAME, "Origin": "https://evil.example"}, {"Sec-Fetch-Site": "same-origin"}):
            self.assertEqual(self.get("/ui/state", headers)[0], 403, headers)
            self.assertEqual(self.get("/clip?url=x", headers)[0], 403, headers)
        self.assertEqual(self.get("/ui/thumb/abcdefabcdef.jpg", {"Sec-Fetch-Site": "cross-site"})[0], 403)
        self.assertEqual(self.get("/app", {"Host": "evil.example"})[0], 403)

    def test_clip_list_records_moves_up_and_copies(self):
        a, b = self.clip("KLIPS_a.mp4"), self.clip("KLIPS_b.mp4", b"y" * 50)
        ch.record_clip("https://www.tiktok.com/@cat/video/1", a, "mp4", "")
        ch.record_clip("https://x.com/news/status/2", b, "mp4", "1.5")
        ch.record_clip("https://www.tiktok.com/@cat/video/1", a, "mp4", "")    # same link again
        clips = json.loads(self.get("/ui/clips", SAME)[2])["clips"]
        self.assertEqual([(c["site"], c["label"], c["speed"]) for c in clips],
                         [("TikTok", "@cat", ""), ("X", "@news", "1.5")])
        self.assertTrue(all(c["exists"] for c in clips))
        self.assertEqual(json.loads(self.get("/ui/copy?id=" + clips[0]["id"], SAME)[2]), {"ok": True})
        os.remove(a)                                     # the temp cleaner took it: make it again
        self.assertEqual(json.loads(self.get("/ui/copy?id=" + clips[0]["id"], SAME)[2]), {"ok": False, "reclip": True})
        self.get("/ui/remove?id=" + clips[1]["id"], SAME)
        self.assertEqual(len(json.loads(self.get("/ui/clips", SAME)[2])["clips"]), 1)
        self.get("/ui/clear", SAME)
        self.assertEqual(json.loads(self.get("/ui/clips", SAME)[2])["clips"], [])

    def test_save_copies_to_downloads(self):
        a = self.clip("KLIPS_a.mp4", b"v" * 80)
        ch.record_clip("https://www.tiktok.com/@cat.fun/video/1", a, "mp4", "")
        entry = ch.load_history()[0]
        dl = os.path.join(os.path.dirname(self.clips), "Downloads")
        os.makedirs(dl)
        revealed = []
        with mock.patch.object(ch, "_downloads_dir", lambda: dl), mock.patch.object(ch, "open_file_native", revealed.append):
            first = json.loads(self.get("/ui/save?id=" + entry["id"], SAME)[2])
            second = json.loads(self.get("/ui/save?id=" + entry["id"], SAME)[2])
            self.assertEqual(json.loads(self.get("/ui/save?id=nope", SAME)[2]), {"ok": False})
            self.assertEqual(self.get("/ui/save?id=" + entry["id"])[0], 403)       # only the page
            os.remove(a)
            self.assertEqual(json.loads(self.get("/ui/save?id=" + entry["id"], SAME)[2]), {"ok": False, "reclip": True})
        self.assertEqual(first, {"ok": True, "name": "KLIPS @cat.fun.mp4"})
        self.assertEqual(second["name"], "KLIPS @cat.fun (2).mp4")
        with open(os.path.join(dl, first["name"]), "rb") as f:
            self.assertEqual(f.read(), b"v" * 80)
        self.assertEqual([os.path.basename(p) for p in revealed], [first["name"], second["name"]])

    def test_media_from_any_page_goes_to_the_clipboard(self):
        copied = []
        ext_headers = {"X-KLIPS-Client": "1", "Origin": "chrome-extension://abc", "X-KLIPS-Token": "t0k",
                       "Content-Type": "video/mp4"}

        def post(path, body, headers):
            req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=body, headers=headers, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=5) as r:
                    return r.status, json.loads(r.read())
            except urllib.error.HTTPError as e:
                return e.code, json.loads(e.read() or b"{}")

        with mock.patch.object(ch, "HELPER_TOKEN", "t0k"), mock.patch.object(ch, "copy_file_to_clipboard", lambda p: copied.append(p) or True):
            code, res = post("/media?ext=webm&source=https%3A%2F%2Fweb.whatsapp.com%2F", b"v" * 5000, ext_headers)
            self.assertEqual((code, res["success"]), (200, True))
            self.assertTrue(res["file"].startswith("KLIPS_media_") and res["file"].endswith(".webm"))
            with open(copied[0], "rb") as f:
                self.assertEqual(f.read(), b"v" * 5000)
            entry = ch.load_history()[0]
            self.assertTrue(entry["url"].startswith("https://web.whatsapp.com/#klips-"))
            # a web page, no token, an odd type or a tiny body: refused
            self.assertEqual(post("/media", b"v" * 5000, {**ext_headers, "X-KLIPS-Token": "nope"})[0], 403)
            self.assertEqual(post("/media", b"v" * 5000, {"Content-Type": "video/mp4", "Origin": "https://evil.example"})[0], 403)
            self.assertEqual(post("/media", b"v" * 10, ext_headers)[0], 403)
            _c, odd = post("/media?ext=exe", b"v" * 5000, ext_headers)
            self.assertTrue(odd["file"].endswith(".mp4"))
        self.assertEqual(len(copied), 2)

    def test_update_banner(self):
        src = os.path.join(os.path.dirname(self.clips), "release")
        os.makedirs(src)
        with open(os.path.join(src, "version.txt"), "w") as f:
            f.write("2.1.90\n")
        state = lambda: json.loads(self.get("/ui/state", SAME)[2])
        started = []
        with mock.patch.dict(ch.LATEST_RELEASE, {"version": "", "at": 0.0}), \
                mock.patch.dict(os.environ, {"KLIPS_UPDATE_SOURCE": src}), \
                mock.patch.object(ch, "start_update", lambda: started.append(1) or True), \
                mock.patch.object(ch, "_installed_version", lambda: {"version": "2.1.82"}):
            with mock.patch.object(ch, "can_self_update", lambda: False):    # dev copy, store-only users
                self.assertEqual(state()["update"], "")
                self.assertEqual(json.loads(self.get("/ui/update", SAME)[2]), {"ok": False})
            with mock.patch.object(ch, "can_self_update", lambda: True):
                state()                                       # starts the check in the background
                for _ in range(50):
                    if ch.LATEST_RELEASE["version"]:
                        break
                    time.sleep(0.05)
                self.assertEqual(state()["update"], "2.1.90")
                self.assertEqual(self.get("/ui/update")[0], 403)                 # only the page
                self.assertEqual(json.loads(self.get("/ui/update", SAME)[2]), {"ok": True})
                self.assertEqual(started, [1])
                with mock.patch.object(ch, "_installed_version", lambda: {"version": "2.1.90"}):
                    self.assertEqual(state()["update"], "")       # already up to date
        with mock.patch.dict(ch.UPDATE_STATUS, {"stage": "idle", "pct": 0, "error": None}):     # other tests change it
            self.assertEqual(json.loads(self.get("/ui/update_status", SAME)[2]), {"stage": "idle", "pct": 0, "error": None})

    def test_list_can_be_switched_off_and_skips_other_inputs(self):
        a = self.clip()
        ch.record_clip("blob:https://x.com/123", a, "mp4", "")
        ch.record_clip(None, a, "mp4", "")
        self.assertEqual(ch.load_history(), [])
        self.get("/ui/set?k=history&v=0", SAME)
        ch.record_clip("https://www.reddit.com/r/aww/comments/1", a, "mp4", "")
        self.assertEqual(ch.load_history(), [])
        self.assertFalse(json.loads(self.get("/ui/state", SAME)[2])["history"])
        self.get("/ui/set?k=history&v=1", SAME)
        ch.record_clip("https://www.reddit.com/r/aww/comments/1", a, "mp3", "2")
        entry = ch.load_history()[0]
        self.assertEqual((entry["label"], entry["fmt"], entry["speed"]), ("r/aww", "mp3", ""))

    def test_list_keeps_the_newest(self):
        a = self.clip()
        with mock.patch.object(ch, "HISTORY_MAX", 3):
            for i in range(5):
                ch.record_clip(f"https://www.youtube.com/shorts/{i}", a, "mp4", "")
                time.sleep(0.01)
        self.assertEqual([e["url"][-1] for e in ch.load_history()], ["4", "3", "2"])

    def test_window_opens_at_most_once_in_a_while(self):
        opened = []
        with mock.patch.object(ch, "open_app_window", lambda: opened.append(1) or True):
            for _ in range(5):                       # a service manager restarting the helper
                ch._open_window_not_too_often()
            self.assertEqual(len(opened), 1)
            old = time.time() - ch.WINDOW_STAMP_SECONDS - 1
            os.utime(ch._app_file("window-opened"), (old, old))
            ch._open_window_not_too_often()
            self.assertEqual(len(opened), 2)

    def test_one_window_brought_forward_not_opened_twice(self):
        started, kw_seen = [], []

        class Proc:
            pid = 0

            def poll(self):
                return None                      # still open

        def popen(cmd, **kw):
            started.append(cmd)
            kw_seen.append(kw)
            return Proc()

        with mock.patch.object(ch, "_frameless_window_possible", lambda: True), \
             mock.patch.object(ch, "WINDOW_PROC", None), \
             mock.patch.object(ch.subprocess, "Popen", popen):
            ch.open_app_window()
            ch.open_app_window()                 # second click on the tray icon / shortcut
            self.assertEqual(len(started), 1)
            self.assertIn("--window", started[0])
            self.assertEqual(kw_seen[0]["env"].get("PYINSTALLER_RESET_ENVIRONMENT"), "1")
            self.assertTrue(os.path.exists(ch._app_file("focus-request")))

    def test_second_start_asks_the_running_one(self):
        with mock.patch.object(ch, "open_app_window", lambda: True) as _:
            code, _h, body = self.get("/ui/open", SAME)
            self.assertEqual((code, json.loads(body)), (200, {"ok": True}))
            self.assertEqual(self.get("/ui/open", {})[0], 403)

    @unittest.skipUnless(sys.platform == "win32", "the tray icon is Windows only")
    def test_tray_menu_builds_and_click_opens_the_window(self):
        """pystray refuses menu actions it can't call; then there is no tray icon at all."""
        with mock.patch.object(ch, "TRAY_ICON", None):
            icon = ch.setup_tray(None)
            self.assertIsNotNone(icon, "the tray icon could not be made")
            default = [i for i in icon.menu.items if i.default]
            self.assertEqual(len(default), 1)
            opened = []
            with mock.patch.object(ch, "open_app_window", lambda: opened.append(1)):
                default[0](icon)
            self.assertEqual(opened, [1])

    def test_mac_launcher_app(self):
        import plistlib
        tmp = tempfile.mkdtemp()
        self.addCleanup(lambda: __import__("shutil").rmtree(tmp, ignore_errors=True))
        app = os.path.join(tmp, "KLIPS.app")
        helper = os.path.join(tmp, 'My "Apps" $x', "KLIPSHelper")
        self.assertTrue(ch.make_mac_launcher(app, helper))
        with open(os.path.join(app, "Contents", "Info.plist"), "rb") as f:
            info = plistlib.load(f)
        self.assertEqual((info["CFBundleExecutable"], info["LSUIElement"]), ("KLIPS", True))
        with open(os.path.join(app, "Contents", "MacOS", "KLIPS"), encoding="utf-8") as f:
            script = f.read()
        self.assertTrue(script.startswith("#!/bin/sh\nexec "))
        self.assertIn('\\"Apps\\" \\$x', script)          # quotes and $ in the path stay literal

    def test_mac_launcher_refreshes_stale_icon(self):
        tmp = tempfile.mkdtemp()
        self.addCleanup(lambda: __import__("shutil").rmtree(tmp, ignore_errors=True))
        app = os.path.join(tmp, "KLIPS.app")
        icns = os.path.join(app, "Contents", "Resources", "KLIPS.icns")
        os.makedirs(os.path.dirname(icns), exist_ok=True)
        with open(icns, "wb") as f:
            f.write(b"old-icns")
        calls = []
        def fake_run(cmd, **kw):
            calls.append(cmd)
            out = cmd[cmd.index("--out") + 1]
            with open(out, "wb") as f:
                f.write(b"new-icns")
            return mock.Mock(returncode=0)
        with mock.patch.object(ch.shutil, "which", return_value="/usr/bin/sips"), \
             mock.patch.object(ch.subprocess, "run", side_effect=fake_run):
            self.assertTrue(ch.make_mac_launcher(app, "/Applications/KLIPS/KLIPSHelper"))
            self.assertEqual(len(calls), 1)
            self.assertTrue(calls[0][4].endswith("icon256.png"))
            # Second call with matching .icon-sha does not invoke sips again
            self.assertTrue(ch.make_mac_launcher(app, "/Applications/KLIPS/KLIPSHelper"))
            self.assertEqual(len(calls), 1)

    def test_post_403_drains_body_and_sets_content_length(self):
        headers = {"X-KLIPS-Client": "1", "Origin": "chrome-extension://abc", "X-KLIPS-Token": "wrong",
                   "Content-Type": "application/octet-stream"}
        with mock.patch.object(ch, "HELPER_TOKEN", "t0k"):
            for path in ("/media", "/post_card"):
                req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=b"x" * 32768, headers=headers, method="POST")
                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(req, timeout=5)
                self.assertEqual(ctx.exception.code, 403)
                body = ctx.exception.read()
                self.assertEqual(int(ctx.exception.headers["Content-Length"]), len(body))
                self.assertEqual(json.loads(body), {"success": False})

    def test_window_switch_does_not_notify(self):
        notes = []
        with mock.patch.object(ch, "IS_ACTIVE", True), mock.patch.object(ch, "TRAY_ICON", mock.Mock()), \
             mock.patch.object(ch, "notify_user", lambda *a: notes.append(a)):
            self.get("/ui/set?k=active&v=0", SAME)
            self.assertEqual(notes, [])
            ch.toggle_active_state()             # from the tray menu: tell the user
            self.assertEqual(len(notes), 1)

    def test_launchd_job_starts_quietly(self):
        with mock.patch.object(ch, "IS_MAC", True):
            with mock.patch.dict(os.environ, {"XPC_SERVICE_NAME": ch.LAUNCH_AGENT_LABEL}):
                self.assertTrue(ch.started_by_service_manager())
            with mock.patch.dict(os.environ, {"XPC_SERVICE_NAME": "application.com.klips.KLIPS.1234"}):
                self.assertFalse(ch.started_by_service_manager())

    def test_launchd_copy_never_opens_a_window(self):
        """The 2.1.76 bug: launchd's copy found KLIPS running, opened a window, exited, and was
        started again, over and over."""
        opened, running = [], [True, True, False]
        with mock.patch.object(ch, "IS_MAC", True), mock.patch.object(ch, "IS_WINDOWS", False), \
             mock.patch.object(ch, "free_port_if_needed", lambda p: None), \
             mock.patch.dict(os.environ, {"XPC_SERVICE_NAME": ch.LAUNCH_AGENT_LABEL}), \
             mock.patch.object(sys, "argv", ["KLIPSHelper"]), \
             mock.patch.object(ch, "setup_log_file", lambda: None), \
             mock.patch.object(ch, "open_app_window", lambda: opened.append(1)), \
             mock.patch.object(ch, "_running_helper_ok", lambda: running.pop(0) if running else False), \
             mock.patch.object(ch, "is_port_in_use", lambda p: True), \
             mock.patch.object(ch.time, "sleep", lambda s: None):
            ch.main()                                  # waits, then finds the port still taken and leaves
        self.assertEqual(opened, [])

    def test_pause_from_the_app(self):
        with mock.patch.object(ch, "IS_ACTIVE", True), mock.patch.object(ch, "notify_user", lambda *a: None):
            self.get("/ui/set?k=active&v=0", SAME)
            self.assertFalse(ch.IS_ACTIVE)
            self.get("/ui/set?k=active&v=1", SAME)
            self.assertTrue(ch.IS_ACTIVE)
        self.assertEqual(self.get("/ui/set?k=nope&v=1", SAME)[0], 400)


if __name__ == "__main__":
    unittest.main()
