"""One-click update (clip_helper.install_update): files are swapped only when the package is right,
and the old version stays when anything goes wrong.   python -m unittest tests.test_update"""
import hashlib
import json
import os
import sys
import tempfile
import unittest
import urllib.request
import zipfile
import tarfile
import threading
from http.server import ThreadingHTTPServer
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import clip_helper as ch  # noqa: E402

REAL_RESTART = ch._restart_into_new_helper     # setUp replaces it


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


class UpdateTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.app = os.path.join(tmp.name, "KLIPS")
        self.ext = os.path.join(self.app, "extension")
        self.source = os.path.join(tmp.name, "source")
        self.helper = os.path.join(self.app, os.path.basename(ch._helper_path()))
        write(os.path.join(self.ext, "manifest.json"), '{"version": "1.0.0"}')
        write(os.path.join(self.ext, "content", "content.js"), "old")
        write(os.path.join(self.ext, "content", "gone.js"), "removed in the new version")
        write(os.path.join(self.ext, "lang.json"), '{"lang": "tr"}')
        write(os.path.join(self.ext, "klips-token.json"), '{"token": "t"}')
        write(self.helper, "old helper")
        self.tested, self.restarts = [], []
        for target, value in {
            "current_dir": self.app, "UPDATE_STAGING": os.path.join(self.app, "update-staging"),
            "IS_FROZEN": True, "winreg": None, "HELPER_TOKEN": "t",
            "_test_new_helper": lambda exe: self.tested.append(read(exe)),
            "_restart_into_new_helper": lambda v, rollback: self.restarts.append((v, rollback)),
            "notify_user": lambda *a: None,
        }.items():
            p = mock.patch.object(ch, target, value)
            p.start()
            self.addCleanup(p.stop)
        p = mock.patch.dict(os.environ, {"KLIPS_UPDATE_SOURCE": self.source})
        p.start()
        self.addCleanup(p.stop)
        p = mock.patch.object(ch.time, "sleep", lambda s: None)
        p.start()
        self.addCleanup(p.stop)
        ch.UPDATE_STATUS.update(stage="idle", pct=0, error=None)

    def package(self, version="1.1.0", manifest=None, helper="new helper", sha=None, extra=None):
        files = {
            "KLIPS/extension/manifest.json": json.dumps({"version": manifest or version}),
            "KLIPS/extension/content/content.js": "new",
            "KLIPS/extension/popup/added.js": "added",
            "KLIPS/" + os.path.basename(self.helper): helper,
            **(extra or {}),
        }
        os.makedirs(self.source, exist_ok=True)
        path = os.path.join(self.source, ch._update_package_name())
        if path.endswith(".zip"):
            with zipfile.ZipFile(path, "w") as z:
                for name, text in files.items():
                    z.writestr(name, text)
        else:
            import io
            with tarfile.open(path, "w:gz") as t:
                for name, text in files.items():
                    ti = tarfile.TarInfo(name)
                    ti.size = len(text.encode())
                    t.addfile(ti, io.BytesIO(text.encode()))
        with open(path, "rb") as f:
            digest = hashlib.sha256(f.read()).hexdigest()
        write(path + ".sha256", (sha or digest) + "  " + os.path.basename(path) + "\n")
        write(os.path.join(self.source, "version.txt"), version)

    def assert_old_version_intact(self):
        self.assertEqual(read(self.helper), "old helper")
        self.assertEqual(ch._manifest_version(self.ext), "1.0.0")
        self.assertEqual(read(os.path.join(self.ext, "content", "content.js")), "old")
        self.assertTrue(os.path.exists(os.path.join(self.ext, "content", "gone.js")))
        self.assertFalse(os.path.exists(os.path.join(self.ext, "popup")))

    def test_installs_new_version_and_keeps_language_and_token(self):
        self.package()
        self.assertEqual(ch.install_update(), "1.1.0")
        self.assertEqual(read(self.helper), "new helper")
        self.assertEqual(self.tested, ["new helper"])
        self.assertEqual(self.restarts[0][0], "1.1.0")
        self.assertEqual(read(os.path.join(self.ext, "content", "content.js")), "new")
        self.assertEqual(read(os.path.join(self.ext, "popup", "added.js")), "added")
        self.assertFalse(os.path.exists(os.path.join(self.ext, "content", "gone.js")))
        self.assertEqual(read(os.path.join(self.ext, "lang.json")), '{"lang": "tr"}')
        self.assertEqual(read(os.path.join(self.ext, "klips-token.json")), '{"token": "t"}')

    def test_rollback_restores_everything(self):
        self.package()
        ch.install_update()
        self.restarts[0][1]()          # what _restart_into_new_helper calls when nothing answers
        self.assert_old_version_intact()
        self.assertEqual(read(os.path.join(self.ext, "klips-token.json")), '{"token": "t"}')

    def test_unchanged_helper_is_not_restarted(self):
        self.package(helper="old helper")
        self.assertEqual(ch.install_update(), "1.1.0")
        self.assertEqual((self.tested, self.restarts), ([], []))
        self.assertEqual(ch._manifest_version(self.ext), "1.1.0")

    def test_version_is_the_installed_one_also_with_a_reused_helper(self):
        self.package(helper="old helper")
        ch.install_update()
        self.assertEqual(ch._installed_version(), {"version": "1.1.0"})
        with mock.patch.object(ch, "IS_FROZEN", False):
            self.assertEqual(ch._installed_version(), {})      # a source checkout: the built-in number

    def test_bad_packages_change_nothing(self):
        cases = {
            "checksum": dict(sha="0" * 64),
            "no checksum": dict(sha="not-found"),
            "other version inside": dict(manifest="1.0.9"),
            "path outside": dict(extra={"KLIPS/../../evil.txt": "x"}),
        }
        for name, kw in cases.items():
            with self.subTest(name):
                self.package(**kw)
                with self.assertRaises(Exception):
                    ch.install_update()
                self.assert_old_version_intact()
                self.assertFalse(os.path.exists(os.path.join(os.path.dirname(self.app), "evil.txt")))

    def test_no_downgrade(self):
        self.package(version="0.9.0")
        self.assertEqual(ch.install_update(), "1.0.0")
        self.assert_old_version_intact()

    def test_blocked_helper_changes_nothing(self):
        self.package()

        def blocked(exe):
            raise ch.UpdateError("blocked")
        with mock.patch.object(ch, "_test_new_helper", blocked):
            ch._update_thread()
        self.assertEqual((ch.UPDATE_STATUS["stage"], ch.UPDATE_STATUS["error"]), ("error", "blocked"))
        self.assert_old_version_intact()

    def test_failure_in_the_middle_of_the_swap_rolls_back(self):
        self.package()
        real, calls = ch._sync_tree, []

        def broken_once(src, dst, keep=()):
            calls.append(1)
            if len(calls) == 1:
                ch.shutil.copyfile(os.path.join(src, "manifest.json"), os.path.join(dst, "manifest.json"))
                raise OSError("disk full")
            real(src, dst, keep)
        with mock.patch.object(ch, "_sync_tree", broken_once), self.assertRaises(ch.UpdateError):
            ch.install_update()
        self.assert_old_version_intact()
        self.assertEqual(self.restarts, [])

    def test_restart_hands_over_or_goes_back(self):
        for answers in (True, False):
            with self.subTest(answers=answers):
                log = []

                class Server:
                    shutdown = server_close = staticmethod(lambda: None)

                class Proc:
                    pid = 0
                    poll = staticmethod(lambda: None if answers else 1)

                def spawn(**env):
                    log.append("spawn new" if env else "spawn old")
                    return Proc
                with mock.patch.object(ch, "HTTP_SERVER", Server), mock.patch.object(ch, "_spawn_helper", spawn), \
                        mock.patch.object(ch, "_new_helper_answers", lambda p: answers), \
                        mock.patch.object(ch.os, "_exit", lambda c: log.append("exit")):
                    REAL_RESTART("1.1.0", lambda: log.append("rollback"))
                self.assertEqual(log, ["spawn new", "exit"] if answers else ["spawn new", "rollback", "spawn old", "exit"])

    def test_endpoint_needs_the_token(self):
        self.package(helper="old helper")
        server = ThreadingHTTPServer(("127.0.0.1", 0), ch.ClipHTTPHandler)
        port = server.server_address[1]
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

        def get(path, **headers):
            req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", headers=headers)
            try:
                with urllib.request.urlopen(req, timeout=10) as r:
                    return json.load(r)
            except urllib.error.HTTPError as e:
                with e:
                    return e.code
        with mock.patch.object(ch, "PORT", port):
            self.assertEqual(get("/update"), 403)
            self.assertEqual(get("/update", **{"X-KLIPS-Client": "1"}), 403)
            # another Firefox add-on passes the general check, but has no token
            self.assertFalse(get("/update", **{"X-KLIPS-Client": "1", "Origin": "moz-extension://x"})["success"])
            self.assertEqual(get("/update_status")["stage"], "idle")
            self.assertEqual(get("/health")["version"], "1.0.0")
            self.assertTrue(get("/update", **{"X-KLIPS-Client": "1", "X-KLIPS-Token": "t"})["success"])
            for t in threading.enumerate():
                if t.name.endswith("(_update_thread)"):
                    t.join(20)
            s = get("/update_status")
            self.assertEqual((s["stage"], s["installed"]), ("done", "1.1.0"))


if __name__ == "__main__":
    unittest.main()
