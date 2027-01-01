"""GET /video/<name>: whole file and byte ranges (the player in a tab needs them to jump around)."""
import importlib
import json
import os
import sys
import tempfile
import io
import struct
import threading
import time
import unittest
import urllib.error
import urllib.request
import zipfile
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

    def test_prepare_then_copy(self):
        path = os.path.join(ch.KLIPS_DIR, "KLIPS_a.mp4")
        base = self.url.split("/video/")[0]
        def request(route):
            req = urllib.request.Request(base + route, headers={"X-KLIPS-Client": "1"})
            with urllib.request.urlopen(req, timeout=5) as r:
                return json.load(r)
        args = "?url=https://x.com/example/status/1234567890123456789"
        with mock.patch.object(ch, "IS_ACTIVE", True), mock.patch.object(ch, "_PREPARED", {}), \
                mock.patch.object(ch, "download_video_ytdlp", return_value={"path": path}) as download, \
                mock.patch.object(ch, "fit_for_chat", side_effect=lambda p:p) as fit, \
                mock.patch.object(ch, "copy_file_to_clipboard", return_value=True) as copy, \
                mock.patch.object(ch, "record_clip") as history:
            with self.assertRaises(urllib.error.HTTPError) as err:
                urllib.request.urlopen(base + "/prepare" + args, timeout=5)
            self.assertEqual(err.exception.code, 403)
            self.assertTrue(request("/prepare" + args + "&job=warm123")["prepared"])
            copy.assert_not_called()
            history.assert_not_called()
            self.assertIsNone(ch.take_prepared("warm123", "wrong", None))
            self.assertIsNone(ch.take_prepared("warm123", args[5:], 360))
            self.assertTrue(request("/clip" + args + "&job=click123&prepared=warm123")["clipboardCopied"])
            download.assert_called_once()
            fit.assert_called_once()
            copy.assert_called_once_with(path)
            history.assert_called_once()
            self.assertNotIn("warm123", ch._PREPARED)

    def test_expired_preparation(self):
        with mock.patch.object(ch, "_PREPARED", {}):
            with mock.patch.object(ch.time, "monotonic", return_value=-500):
                ch.remember_prepared("old123", "url", None, os.path.join(ch.KLIPS_DIR, "KLIPS_a.mp4"))
            self.assertIsNone(ch.take_prepared("old123", "url", None))

    def test_whole_file(self):
        self.assertEqual(self.get(), (200, None, DATA))

    def test_ranges(self):
        n = len(DATA)
        self.assertEqual(self.get("bytes=0-"), (206, f"bytes 0-{n - 1}/{n}", DATA))
        self.assertEqual(self.get("bytes=100-70000"), (206, f"bytes 100-70000/{n}", DATA[100:70001]))
        self.assertEqual(self.get("bytes=-10"), (206, f"bytes {n - 10}-{n - 1}/{n}", DATA[-10:]))
        self.assertEqual(self.get(f"bytes={n}-"), (416, f"bytes */{n}", b""))
        self.assertEqual(self.get("bytes=junk")[0], 200)



class StoreTokenTest(unittest.TestCase):
    """POST /token hands the per-start token to the Chrome Web Store copy of KLIPS and to nobody else."""

    def test_only_the_store_extension(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), ch.ClipHTTPHandler)
        port = server.server_address[1]
        for p in (mock.patch.object(ch, "PORT", port), mock.patch.object(ch, "HELPER_TOKEN", "secret"),
                  mock.patch.object(ch, "STORE_EXTENSION_IDS", frozenset({"a" * 32}))):
            p.start()
            self.addCleanup(p.stop)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

        def ask(origin, client="1", path="/token"):
            headers = {k: v for k, v in (("Origin", origin), ("X-KLIPS-Client", client)) if v}
            req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=b"", headers=headers, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=5) as r:
                    return r.read().decode()
            except urllib.error.HTTPError as e:
                self.assertNotIn("secret", e.read().decode())
                return e.code

        good = "chrome-extension://" + "a" * 32
        self.assertIn("secret", ask(good))
        for args in (("chrome-extension://" + "b" * 32,), ("https://evil.example",), (None,), (good, None), (good, "1", "/clip")):
            self.assertEqual(ask(*args), 403, args)


class PrivilegedRequestTest(unittest.TestCase):
    """Firefox needs no token, Chromium does, web pages never get through (headers as the browsers send them)."""

    def test_who_gets_in(self):
        firefox = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:161.0) Gecko/20100101 Firefox/161.0", "X-KLIPS-Client": "1"}
        chrome = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
                  "X-KLIPS-Client": "1", "Sec-Fetch-Site": "none"}
        ext = "chrome-extension://" + "a" * 32
        cases = [
            (True, {**firefox, "Sec-Fetch-Site": "same-origin"}),                                  # permission for 127.0.0.1
            (True, {**firefox, "Sec-Fetch-Site": "cross-site", "Origin": "moz-extension://x"}),    # without it
            (True, {**chrome, "X-KLIPS-Token": "secret"}),
            (True, {**chrome, "X-KLIPS-Token": "secret", "Origin": ext}),
            (False, chrome),
            (False, {**chrome, "Origin": ext}),
            (False, {**chrome, "User-Agent": firefox["User-Agent"]}),                              # Chromium posing as Firefox
            (False, {**firefox, "Sec-Fetch-Site": "cross-site", "Origin": "https://evil.example"}),
            (False, {**firefox, "Sec-Fetch-Site": "cross-site", "Origin": "null"}),
            (False, {"User-Agent": firefox["User-Agent"], "Sec-Fetch-Site": "cross-site"}),        # <img>, no-cors
            (False, {"X-KLIPS-Client": "1"}),
        ]
        with mock.patch.object(ch, "HELPER_TOKEN", "secret"):
            for expected, headers in cases:
                self.assertEqual(ch.privileged_request_ok(headers), expected, headers)


class YtDlpTest(unittest.TestCase):
    """Loading yt-dlp from its updated zip, and downloads next to each other."""

    def test_zip_brings_the_youtube_solver(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "yt-dlp.zip")
            with zipfile.ZipFile(path, "w") as z:
                for name in ("yt_dlp/__init__.py", "yt_dlp_ejs/__init__.py", "yt_dlp_ejs/yt/__init__.py"):
                    z.writestr(name, "")
            before = ch.YTDLP_ACTIVE_ZIP
            self.addCleanup(ch._activate_ytdlp_zip, before)
            ch._activate_ytdlp_zip(path)
            for name in ("yt_dlp", "yt_dlp_ejs", "yt_dlp_ejs.yt"):
                self.assertTrue(importlib.import_module(name).__file__.startswith(path), name)
            ch._activate_ytdlp_zip(None)
            self.assertNotIn("yt_dlp_ejs", sys.modules)

    def test_downloads_run_together_and_a_swap_waits(self):
        use, both, swapped = ch._YtDlpUse(), threading.Barrier(2, timeout=5), threading.Event()
        leave = threading.Event()

        def download():
            with use:
                both.wait()               # only passes when two are inside at once
                leave.wait(5)

        def swap():
            with use.alone():
                swapped.set()
        downloads = [threading.Thread(target=download) for _ in range(2)]
        for t in downloads:
            t.start()
        while use._running < 2:
            time.sleep(0.01)
        swapper = threading.Thread(target=swap)
        swapper.start()
        self.assertFalse(swapped.wait(0.2))
        leave.set()
        self.assertTrue(swapped.wait(5))
        for t in downloads + [swapper]:
            t.join()
        self.assertFalse(both.broken)


class YouTubeQuickWayTest(unittest.TestCase):
    """The quick client goes first; what it can't get goes the usual way. A cancel ends both."""

    ARGS = ["-f", "bestvideo[vcodec^=avc]+bestaudio/best[ext=mp4][height<=720]/best", "--", "https://youtu.be/abcdefghijk"]

    def test_quick_then_usual(self):
        with mock.patch.object(ch, "run_ytdlp", side_effect=["a.mp4"]) as run:
            self.assertEqual(ch.run_ytdlp_youtube(self.ARGS), "a.mp4")
        quick = run.call_args_list[0].args[0]
        self.assertIn("youtube:player_client=visionos;skip=hls", quick)
        self.assertIn("bestvideo[vcodec^=avc]+bestaudio", quick)
        with mock.patch.object(ch, "run_ytdlp", side_effect=[RuntimeError("no formats"), "b.mp4"]) as run:
            self.assertEqual(ch.run_ytdlp_youtube(self.ARGS), "b.mp4")
        self.assertEqual(run.call_args_list[1].args[0], self.ARGS)

    def test_cancel(self):
        with mock.patch.object(ch, "run_ytdlp", side_effect=ch.ClipCancelled()) as run:
            self.assertRaises(ch.ClipCancelled, ch.run_ytdlp_youtube, self.ARGS)
        self.assertEqual(run.call_count, 1)


class RangeTest(unittest.TestCase):
    """The seconds of a range are found in the stream's own index."""

    def head(self, sizes, version=0, first=0, offset=0):
        refs = b"".join(struct.pack(">III", n, 5000, 0x90000000) for n in sizes)
        times = struct.pack(">QQ" if version else ">II", first, offset)
        body = struct.pack(">B3xII", version, 1, 1000) + times + struct.pack(">HH", 0, len(sizes)) + refs
        return struct.pack(">I4s", 12, b"ftyp") + b"isom" + struct.pack(">I4s", len(body) + 8, b"sidx") + body

    def test_index(self):
        for version in (0, 1):
            head = self.head([100, 200, 300], version, offset=7)
            init, segments = ch._mp4_segments(head + b"moof")
            at = len(head) + 7
            self.assertEqual(init, head[:12])
            self.assertEqual(segments, [(0, at, at + 99), (5, at + 100, at + 299), (10, at + 300, at + 599)])

    def test_no_index(self):
        for head in (b"", b"\x1aE\xdf\xa3" + b"\0" * 40, self.head([100, 200])[:40], self.head([1 << 31 | 100]),
                     struct.pack(">I4s", 8, b"moof") + self.head([100])):
            self.assertRaises(ValueError, ch._mp4_segments, head)

    def test_range_uses_it(self):
        args = ["--download-sections", "*60-90"] + YouTubeQuickWayTest.ARGS
        with mock.patch.object(ch, "FFMPEG_PATH", "ffmpeg"), mock.patch.object(ch, "run_ytdlp_range", side_effect=[RuntimeError("login"), "c.mp4"]) as run:
            self.assertEqual(ch.run_ytdlp_youtube(args), "c.mp4")
        self.assertEqual(run.call_args_list[1].args[0], args)


class LiveBackTest(unittest.TestCase):
    """YouTube live: older pieces than the playlist lists, the same ones for picture and sound."""

    def test_pieces(self):
        asked = []

        def urlopen(req, timeout=None):
            asked.append(req.full_url)
            kind = req.full_url.split("/")[3]
            last = {"v": 105, "a": 106}[kind]
            text = "#EXTM3U\n" + "".join(f"#EXTINF:5.0,\nhttps://host/{kind}/sq/{n}/seg.ts\n" for n in range(last - 5, last + 1))
            return io.BytesIO(text.encode() if req.full_url.endswith("m3u8") else b"piece")

        with tempfile.TemporaryDirectory() as d, mock.patch.object(ch.urllib.request, "urlopen", urlopen), mock.patch.object(ch, "run_ffmpeg") as ffmpeg:
            ch._youtube_live_back([{"url": "https://host/v/x.m3u8"}, {"url": "https://host/a/x.m3u8"}], {}, 58, os.path.join(d, "o.mp4"))
            self.assertEqual(os.listdir(d), [])
        self.assertEqual(ffmpeg.call_count, 1)
        for kind in "va":
            self.assertEqual(sorted(int(u.split("/")[5]) for u in asked if f"/{kind}/sq/" in u), list(range(94, 106)))


class AlbumTest(unittest.TestCase):
    """Instagram album: the video that is showing, else the first one; never a picture."""

    def picked(self, url, entries):
        ydl = mock.Mock()
        ydl.extract_info.return_value = {"id": "post", "extractor": "Instagram", **({"entries": entries} if entries is not None else {})}
        ch._pick_album_video(ydl, url)
        return ydl.process_ie_result.call_args.args[0]["id"]

    def test_pick(self):
        photo, a, b = {"id": "photo", "formats": []}, {"id": "a", "formats": [1]}, {"id": "b", "formats": [1]}
        url = "https://www.instagram.com/p/abcdefghijk/"
        self.assertEqual(self.picked(url, None), "post")
        self.assertEqual(self.picked(url, [photo, a, b]), "a")
        self.assertEqual(self.picked(url + "?img_index=3", [photo, a, b]), "b")
        self.assertEqual(self.picked(url + "?img_index=1", [photo, a, b]), "a")
        self.assertEqual(self.picked(url + "?img_index=9", [photo, a, b]), "a")
        self.assertRaises(RuntimeError, self.picked, url, [photo])


class ResultTest(unittest.TestCase):
    """/result gives the answer of a clip to an extension whose worker was stopped meanwhile."""

    def test_kept_answer(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), ch.ClipHTTPHandler)
        port = server.server_address[1]
        for p in (mock.patch.object(ch, "PORT", port), mock.patch.object(ch, "HELPER_TOKEN", "secret")):
            p.start()
            self.addCleanup(p.stop)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

        def ask(job, token="secret"):
            req = urllib.request.Request(f"http://127.0.0.1:{port}/result?job={job}", headers={"X-KLIPS-Client": "1", "X-KLIPS-Token": token})
            try:
                with urllib.request.urlopen(req, timeout=5) as r:
                    return json.load(r)
            except urllib.error.HTTPError as e:
                return e.code

        self.addCleanup(setattr, ch._progress_local, "job", None)
        ch._progress_local.job = "abcdef1234"
        self.assertEqual(ask("abcdef1234"), {"known": False, "result": None})
        ch.set_progress(10)
        self.assertEqual(ask("abcdef1234"), {"known": True, "result": None})
        ch.keep_result({"success": True, "filename": "a.mp4"})
        self.assertEqual(ask("abcdef1234")["result"]["filename"], "a.mp4")
        self.assertEqual(ask("abcdef1234", "wrong"), 403)


class PostCardTest(unittest.TestCase):
    """The post card above a video: kept once, only as a PNG, and a failed FFmpeg run keeps the plain clip."""

    def test_all_menu_speeds_reach_encoder(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(ch, "FFMPEG_PATH", "ffmpeg"), \
                mock.patch.object(ch.subprocess, "run") as probe:
            probe.return_value.stderr = "Video: h264, 24 fps, Audio: aac"
            for value in ("0.5", "0.75", "1.25", "1.5", "2"):
                self.assertIn(value, ch.SPEED_PARAMS)
                clip = os.path.join(d, "clip.mp4")
                open(clip, "wb").close()
                with mock.patch.object(ch, "run_ffmpeg") as encode:
                    ch.change_speed(clip, float(value))
                    encode.assert_called_once()
                    self.assertIn("atempo=" + value, encode.call_args.args[0])

    def test_speed_needs_ffmpeg(self):
        """1.5x / 2x only, only MP4, and without FFmpeg the clip stays as it is."""
        with tempfile.TemporaryDirectory() as d:
            clip = os.path.join(d, "clip.mp4")
            open(clip, "wb").close()
            with mock.patch.object(ch, "FFMPEG_PATH", None):
                self.assertEqual(ch.change_speed(clip, 2.0), clip)
            with mock.patch.object(ch, "FFMPEG_PATH", "ffmpeg"), mock.patch.object(ch.subprocess, "run") as run:
                self.assertEqual(ch.change_speed(clip, 3.0), clip)
                self.assertEqual(ch.change_speed(os.path.join(d, "a.mp3"), 2.0), os.path.join(d, "a.mp3"))
                run.assert_not_called()

    def test_width(self):
        """At most 1080 wide, at most 1920 tall together, no blowing up of a small video."""
        with tempfile.TemporaryDirectory() as d:
            png = os.path.join(d, "c.png")
            with open(png, "wb") as f:
                f.write(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR" + (1080).to_bytes(4, "big") + (540).to_bytes(4, "big"))
            probe = lambda size: f"Stream #0:0: Video: h264, yuv420p, {size}, 30 fps"
            self.assertEqual(ch.post_card_width(probe("1280x720"), png), 1080)       # 540 + 608 tall
            self.assertEqual(ch.post_card_width(probe("720x1280"), png), 720)        # 360 + 1280 tall
            self.assertEqual(ch.post_card_width(probe("1080x1920"), png), 842)       # held to 1920 tall
            self.assertEqual(ch.post_card_width("no video here", png), 1080)

    def test_x_post_uses_selected_mp4(self):
        url = "https://x.com/user/status/1234567890123456789"
        src = "https://video.twimg.com/ext_tw_video/123/vid/720x720/movie.mp4?tag=12"
        with mock.patch.object(ch, "download_direct_stream", return_value={"path": "clip.mp4"}) as direct:
            self.assertEqual(ch.download_video_ytdlp(url, dom_src=src, for_post=True)["path"], "clip.mp4")
            direct.assert_called_once_with(src, "direct_video", referer=url, for_post=True)

    def test_card(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(ch, "KLIPS_DIR", d), mock.patch.object(ch, "POST_CARDS", {}):
            self.assertIsNone(ch.save_post_card(b"GIF89a not a png"))
            card = ch.save_post_card(b"\x89PNG\r\n\x1a\n" + b"\0" * 64)
            self.assertRegex(card, r"^[a-f0-9]{24}$")
            clip = os.path.join(d, "clip.mp4")
            open(clip, "wb").close()
            with mock.patch.object(ch, "FFMPEG_PATH", "ffmpeg"), mock.patch.object(ch, "run_ffmpeg", side_effect=RuntimeError("bad")):
                self.assertEqual(ch.add_post_card(clip, card), clip)
            self.assertFalse([n for n in os.listdir(d) if n.startswith("card_")])
            self.assertEqual(ch.add_post_card(clip, card), clip)   # used once

    def test_cleanup_sweeps_orphaned_post_cards(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(ch, "KLIPS_DIR", d), mock.patch.object(ch, "POST_CARDS", {}):
            old_card = os.path.join(d, "card_old000000000000000000000.png")
            with open(old_card, "wb") as f:
                f.write(b"\x89PNG\r\n\x1a\n")
            os.utime(old_card, (time.time() - 1200, time.time() - 1200))
            active_id = ch.save_post_card(b"\x89PNG\r\n\x1a\n" + b"\0" * 32)
            active_card = ch.POST_CARDS[active_id][1]
            ch.cleanup_temp_files(max_age_seconds=600, max_files=5)
            self.assertFalse(os.path.exists(old_card))
            self.assertTrue(os.path.exists(active_card))
            # /clean (max_files=0) clears everything including active cards
            ch.cleanup_temp_files(max_age_seconds=0, max_files=0, max_total_bytes=0)
            self.assertFalse(os.path.exists(active_card))
            self.assertEqual(ch.POST_CARDS, {})

    def test_vimeo_player_embed_fallback(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(ch, "KLIPS_DIR", d):
            out = os.path.join(d, "v.mp4")
            with open(out, "wb") as f:
                f.write(b"0" * 20000)
            calls = []
            def fake_run(cmd):
                calls.append(list(cmd))
                if len(calls) == 1:
                    raise RuntimeError("ERROR: [vimeo] 76979871: The web client only works when logged-in.")
                return out
            with mock.patch.object(ch, "run_ytdlp", side_effect=fake_run), \
                    mock.patch.object(ch, "ensure_whatsapp_compatible", return_value=out):
                res = ch.download_video_ytdlp("https://vimeo.com/76979871")
            self.assertEqual(res, {"path": out})
            self.assertEqual(len(calls), 2)
            self.assertEqual(calls[1][-1], "https://player.vimeo.com/video/76979871")
            self.assertIn("--referer", calls[1])


class SoundTest(unittest.TestCase):
    """Save sound only (MP3): the sound of the video that was pressed."""

    def run_it(self, url, answers, sound=True, **kw):
        calls = []

        def download(u, **k):
            calls.append((k.get("media_format", "mp4"), getattr(ch._progress_local, "sound_only", False)))
            return answers.pop(0)
        with mock.patch.object(ch, "FFMPEG_PATH", "ffmpeg"), mock.patch.object(ch, "download_video_ytdlp", side_effect=download), \
                mock.patch.object(ch, "extract_mp3", side_effect=lambda p: p.replace(".mp4", ".mp3") if sound else None):
            res = ch.download_sound(url, **kw)
        self.assertFalse(ch._progress_local.sound_only if hasattr(ch._progress_local, "sound_only") else False)
        return res, calls

    def test_routes(self):
        tiktok = "https://www.tiktok.com/@a/video/1"
        # the page says which video: it comes the usual way, unconverted, and its sound is taken out
        self.assertEqual(self.run_it(tiktok, [{"path": "a.mp4"}], dom_src="blob:x"), ({"path": "a.mp3"}, [("mp4", True)]))
        # a bare link: the sound alone, and the video when that fails
        self.assertEqual(self.run_it(tiktok, [{"path": "b.mp3"}]), ({"path": "b.mp3"}, [("mp3", False)]))
        self.assertEqual(self.run_it(tiktok, [None, {"path": "b.mp4"}]), ({"path": "b.mp3"}, [("mp3", False), ("mp4", True)]))
        # YouTube never downloads the picture
        self.assertEqual(self.run_it("https://www.youtube.com/watch?v=jNQXAC9IVRw", [None], dom_src="blob:x"), (None, [("mp3", False)]))

    def test_silent_video(self):
        res, _ = self.run_it("https://x.com/a/status/1", [{"path": "a.mp4"}], sound=False, dom_src="blob:x")
        self.assertEqual(res["message"], "Bu videoda ses yok.")


if __name__ == "__main__":
    unittest.main()