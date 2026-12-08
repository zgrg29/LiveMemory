import ctypes
from ctypes import wintypes
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from benchmark import distance, tokens
from prototype import fetch, normalize, run_child, write_json


class SpeechPrototypeTest(unittest.TestCase):
    def test_formats_preserve_source_coordinates_and_hallucination_evidence(self):
        cpp = {"result": {"language": "ja"}, "transcription": [
            {"offsets": {"from": 100, "to": 8000}, "text": " 原文 "},
            {"offsets": {"from": 6500, "to": 7000}, "text": "padding"},
        ]}
        language, spans = normalize(cpp, "cpp", 5120, 12_000)
        self.assertEqual(language, "ja")
        self.assertEqual(spans, [{"start_ms": 12100, "end_ms": 17120, "original_text": " 原文 ",
                                 "edited_text": None, "language": None, "speaker_id": None}])
        self.assertEqual(cpp["transcription"][1]["text"], "padding")
        language, spans = normalize({"language": "zh", "segments": [
            {"start": 0.2, "end": 0.6, "text": "直播"}]}, "faster", 1000, 20_000)
        self.assertEqual((language, spans[0]["start_ms"], spans[0]["end_ms"]), ("zh", 20200, 20600))
        with self.assertRaises(ValueError):
            normalize({"language": "zh", "segments": [
                {"start": 0.7, "end": 0.6, "text": "逆序"}]}, "faster", 1000, 0)

    def test_scoring_and_atomic_json(self):
        self.assertEqual(distance(tokens("直播，开始", "zh"), tokens("直播结束", "zh")), 2)
        self.assertEqual(distance(tokens("Round two!", "en"), tokens("round 2", "en")), 1)
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "result.json"
            write_json(target, {"first": True})
            write_json(target, {"second": "日本語"})
            self.assertEqual(json.loads(target.read_text(encoding="utf-8")), {"second": "日本語"})
            self.assertEqual(list(target.parent.iterdir()), [target])

    def test_running_process_cancels_and_releases_file(self):
        with tempfile.TemporaryDirectory() as directory:
            work = Path(directory)
            flag = work / "cancel"
            started = work / "started"
            release = work / "should-not-exist"
            command = [sys.executable, "-c",
                       "from pathlib import Path; import time; Path('started').touch(); "
                       "time.sleep(2); Path('should-not-exist').touch()"]
            def request_cancel():
                deadline = time.monotonic() + 4
                while not started.exists() and time.monotonic() < deadline:
                    time.sleep(0.02)
                flag.touch()
            canceller = threading.Thread(target=request_cancel)
            canceller.start()
            try:
                with self.assertRaises(InterruptedError):
                    run_child(command, work, "worker.log", flag, 6)
            finally:
                canceller.join()
            self.assertTrue(started.exists())
            self.assertFalse(release.exists())
            (work / "worker.log").unlink()

    def test_nonzero_worker_exit(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(RuntimeError, "Child exit 7"):
                run_child([sys.executable, "-c", "import time; time.sleep(0.2); raise SystemExit(7)"],
                          Path(directory), "failure.log", None, 4)

    def test_download_rejects_wrong_hash_and_reuses_verified_cache(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "model.bin"
            target.write_bytes(b"previous")
            options = SimpleNamespace(url="https://example.invalid/model", target=target,
                                      sha256=hashlib.sha256(b"valid").hexdigest(), bytes=5)
            response = io.BytesIO(b"wrong")
            response.geturl = lambda: options.url
            with patch("prototype.urllib.request.urlopen", return_value=response):
                with self.assertRaisesRegex(ValueError, "hash mismatch"):
                    fetch(options)
            self.assertEqual(target.read_bytes(), b"previous")
            self.assertEqual(list(target.parent.iterdir()), [target])
            target.write_bytes(b"valid")
            with patch("prototype.urllib.request.urlopen") as request:
                fetch(options)
                request.assert_not_called()

    @unittest.skipUnless(os.name == "nt", "Windows job object")
    def test_hard_parent_exit_kills_assigned_child(self):
        with tempfile.TemporaryDirectory() as directory:
            work = Path(directory)
            child = ("import os,time; from pathlib import Path; "
                     "Path('pid').write_text(str(os.getpid())); time.sleep(20)")
            wrapper = ("from pathlib import Path; import sys; from prototype import run_child; "
                       f"run_child([sys.executable, '-c', {child!r}], "
                       "Path(sys.argv[1]), 'worker.log', None, 25)")
            parent = subprocess.Popen([sys.executable, "-c", wrapper, str(work)],
                                      cwd=Path(__file__).resolve().parent)
            api = ctypes.WinDLL("kernel32", use_last_error=True)
            api.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
            api.OpenProcess.restype = wintypes.HANDLE
            api.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
            api.CloseHandle.argtypes = [wintypes.HANDLE]
            handle = None
            try:
                pid_file = work / "pid"
                deadline = time.monotonic() + 8
                while not pid_file.exists() and parent.poll() is None and time.monotonic() < deadline:
                    time.sleep(0.05)
                handle = api.OpenProcess(0x100000, False, int(pid_file.read_text()))
                self.assertTrue(handle)
                self.assertEqual(api.WaitForSingleObject(handle, 0), 258)
                parent.kill()
                parent.wait(timeout=5)
                self.assertEqual(api.WaitForSingleObject(handle, 5000), 0)
            finally:
                if parent.poll() is None:
                    parent.kill()
                    parent.wait()
                if handle:
                    api.CloseHandle(handle)


if __name__ == "__main__":
    unittest.main()
