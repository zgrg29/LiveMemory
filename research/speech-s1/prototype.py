"""Standalone S1 speech adapter. No LiveMemory state or credentials."""
import argparse
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
import wave


def write_json(path, value):
    path = Path(path)
    staging = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                         delete=False) as stream:
            staging = Path(stream.name)
            json.dump(value, stream, ensure_ascii=False, indent=2)
        staging.replace(path)
    finally:
        if staging is not None:
            staging.unlink(missing_ok=True)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def fetch(args):
    target = args.target.resolve()
    if urllib.parse.urlsplit(args.url).scheme != "https":
        raise ValueError("HTTPS required")
    if args.bytes <= 0:
        raise ValueError("Expected positive manifest size")
    if not len(args.sha256) == 64 or any(c not in "0123456789abcdef" for c in args.sha256):
        raise ValueError("Expected lowercase SHA-256")
    if target.is_file() and digest(target) == args.sha256:
        print(f"cache hit: {target.stat().st_size} bytes")
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as stream:
        staging = Path(stream.name)
    try:
        with urllib.request.urlopen(args.url, timeout=60) as response, staging.open("wb") as out:
            if urllib.parse.urlsplit(response.geturl()).scheme != "https":
                raise ValueError("HTTPS redirect required")
            count = 0
            while chunk := response.read(1024 * 1024):
                count += len(chunk)
                if count > args.bytes:
                    raise ValueError("Download exceeds manifest size")
                out.write(chunk)
        if count != args.bytes or digest(staging) != args.sha256:
            raise ValueError("Model size or hash mismatch")
        staging.replace(target)
        print(f"verified: {count} bytes")
    finally:
        staging.unlink(missing_ok=True)


class ProcessMetrics(ctypes.Structure):
    _fields_ = [("size", wintypes.DWORD), ("faults", wintypes.DWORD)] + [
        (name, ctypes.c_size_t) for name in (
            "peak_working_set", "working_set", "peak_paged", "paged",
            "peak_nonpaged", "nonpaged", "pagefile", "peak_pagefile")
    ]


class JobLimits(ctypes.Structure):
    _fields_ = [
        ("process_time", ctypes.c_longlong), ("job_time", ctypes.c_longlong),
        ("flags", wintypes.DWORD), ("min_ws", ctypes.c_size_t), ("max_ws", ctypes.c_size_t),
        ("active", wintypes.DWORD), ("affinity", ctypes.c_size_t),
        ("priority", wintypes.DWORD), ("scheduling", wintypes.DWORD),
        ("io", ctypes.c_ulonglong * 6), ("memory", ctypes.c_size_t * 4),
    ]


class WindowsJob:
    def __init__(self):
        self.api = ctypes.WinDLL("kernel32", use_last_error=True)
        self.api.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
        self.api.CreateJobObjectW.restype = wintypes.HANDLE
        self.api.SetInformationJobObject.argtypes = [
            wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
        self.api.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        self.api.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        self.api.OpenProcess.restype = wintypes.HANDLE
        self.api.CloseHandle.argtypes = [wintypes.HANDLE]
        self.api.GetProcessTimes.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4
        self.memory = ctypes.WinDLL("psapi", use_last_error=True).GetProcessMemoryInfo
        self.memory.argtypes = [wintypes.HANDLE, ctypes.POINTER(ProcessMetrics), wintypes.DWORD]
        self.handle = self.api.CreateJobObjectW(None, None)
        if not self.handle:
            raise ctypes.WinError(ctypes.get_last_error())
        limits = JobLimits()
        limits.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not self.api.SetInformationJobObject(self.handle, 9, ctypes.byref(limits), ctypes.sizeof(limits)):
            error = ctypes.WinError(ctypes.get_last_error())
            self.close()
            raise error
        self.process = None

    def attach(self, pid):
        self.process = self.api.OpenProcess(0x0501, False, pid)
        if not self.process or not self.api.AssignProcessToJobObject(self.handle, self.process):
            raise ctypes.WinError(ctypes.get_last_error())

    def sample(self):
        data = ProcessMetrics()
        data.size = ctypes.sizeof(data)
        if self.memory(self.process, ctypes.byref(data), data.size):
            return data.peak_working_set
        return 0

    def cpu_seconds(self):
        values = [wintypes.FILETIME() for _ in range(4)]
        if not self.api.GetProcessTimes(self.process, *(ctypes.byref(v) for v in values)):
            return None
        return sum((v.dwHighDateTime << 32) | v.dwLowDateTime for v in values[2:]) / 10_000_000

    def close(self):
        if getattr(self, "process", None):
            self.api.CloseHandle(self.process)
        self.api.CloseHandle(self.handle)


def run_child(command, work, log_name, cancel_file, timeout):
    if cancel_file and cancel_file.exists():
        raise InterruptedError("Cancelled")
    start = time.monotonic()
    env = dict(os.environ, HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
    job = WindowsJob() if os.name == "nt" else None
    peak = 0
    process = None
    log_path = work / log_name
    try:
        with log_path.open("wb") as log:
            process = subprocess.Popen(command, cwd=work, env=env, stdin=subprocess.DEVNULL,
                                       stdout=log, stderr=subprocess.STDOUT,
                                       creationflags=subprocess.BELOW_NORMAL_PRIORITY_CLASS if job else 0)
            if job:
                job.attach(process.pid)
            while process.poll() is None:
                if cancel_file and cancel_file.exists():
                    raise InterruptedError("Cancelled")
                if time.monotonic() - start > timeout:
                    raise TimeoutError(f"Child timed out after {timeout}s")
                if job:
                    peak = max(peak, job.sample())
                time.sleep(0.05)
        if process.returncode:
            detail = log_path.read_bytes()[-1600:].decode("utf-8", errors="replace")
            raise RuntimeError(f"Child exit {process.returncode}\n{detail}")
        elapsed = time.monotonic() - start
        cpu = job.cpu_seconds() if job else None
        return {"wall_seconds": elapsed, "cpu_seconds": cpu,
                "average_cpu_cores": cpu / elapsed if cpu is not None else None,
                "peak_working_set_bytes": max(peak, job.sample()) if job else None}
    finally:
        if process is not None and process.poll() is None:
            process.kill()
            process.wait()
        if job:
            job.close()


def normalize(raw, engine, duration_ms, offset_ms):
    if engine == "cpp":
        language = raw["result"].get("language")
        rows = [(row["offsets"]["from"], row["offsets"]["to"], row["text"]) for row in raw["transcription"]]
    else:
        language = raw["language"]
        rows = [(round(row["start"] * 1000), round(row["end"] * 1000), row["text"])
                for row in raw["segments"]]
    segments = []
    for start, end, text in rows:
        if not isinstance(text, str) or not 0 <= start <= end:
            raise ValueError("Invalid engine segment")
        if start >= duration_ms:
            continue  # Engine padding is preserved in raw JSON only.
        segments.append({"start_ms": start + offset_ms,
                         "end_ms": min(end, duration_ms) + offset_ms,
                         "original_text": text, "edited_text": None,
                         "language": None, "speaker_id": None})
    return language, sorted(segments, key=lambda row: row["start_ms"])


def transcribe(args):
    original = args.input.resolve(strict=True)
    model = args.model.resolve(strict=True)
    ffmpeg = args.ffmpeg.resolve(strict=True)
    executable = args.cpp.resolve(strict=True) if args.engine == "cpp" else Path(sys.executable)
    output = args.output.resolve()
    stop = args.cancel_file.resolve() if args.cancel_file else None
    if args.offset_ms < 0 or args.threads < 1 or args.timeout <= 0 or args.max_hours <= 0:
        raise ValueError("Invalid offset, threads or time limit")
    if output in {original, model, ffmpeg, executable} or (model.is_dir() and output.is_relative_to(model)):
        raise ValueError("Output cannot replace input, tools or model data")
    if not original.is_file():
        raise ValueError("Input must be a local regular file")
    with tempfile.TemporaryDirectory(prefix="speech-s1-", dir=output.parent) as temp:
        work = Path(temp)
        media = work / "audio.wav"
        max_seconds = args.max_hours * 3600
        decode = run_child([ffmpeg, "-nostdin", "-v", "error", "-protocol_whitelist", "file",
                            "-i", original, "-map", "0:a:0", "-t", str(max_seconds + 1),
                            "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", media],
                           work, "decode.log", stop, args.timeout)
        with wave.open(str(media), "rb") as wav:
            duration_ms = round(wav.getnframes() * 1000 / wav.getframerate())
        if not 0 < duration_ms <= max_seconds * 1000:
            raise ValueError("Decoded audio exceeds duration limit or is empty")
        raw_file = work / "raw.json"
        if args.engine == "cpp":
            command = [executable, "-m", model, "-f", media, "-l", args.language,
                       "-t", str(args.threads), "-ng", "-bs", "5", "-oj", "-of", work / "raw"]
            if args.vad:
                command.extend(["--vad", "--vad-model", args.vad_model.resolve(strict=True)])
        else:
            command = [executable, Path(__file__).resolve(), "_faster", model, media, raw_file,
                       args.language, str(args.threads), str(bool(args.vad))]
        metrics = run_child(command, work, "recognition.log", stop, args.timeout)
        raw = json.loads(raw_file.read_text(encoding="utf-8"))
        language, segments = normalize(raw, args.engine, duration_ms, args.offset_ms)
        if stop and stop.exists():
            raise InterruptedError("Cancelled")
        log = (work / "recognition.log").read_text(encoding="utf-8", errors="replace")
        load_line = next((line for line in log.splitlines() if "load time =" in line), None)
        write_json(output, {"schema_version": 1, "source_id": args.source_id or original.name,
                           "time_basis": "source_offset_ms", "source_offset_ms": args.offset_ms,
                           "duration_ms": duration_ms, "engine": args.engine, "model": model.name,
                           "requested_language": args.language, "detected_language": language,
                           "threads": args.threads, "vad": bool(args.vad), "decode": decode,
                           "recognition": {**metrics, "rtf": metrics["wall_seconds"] * 1000 / duration_ms,
                                           "engine_load_line": load_line},
                           "segments": segments, "engine_result": raw})


def faster_worker(args):
    from faster_whisper import WhisperModel
    import numpy as np
    started = time.monotonic()
    model = WhisperModel(str(args.model), device="cpu", compute_type="int8",
                         local_files_only=True, cpu_threads=args.threads, num_workers=1)
    loaded = time.monotonic()
    with wave.open(str(args.input), "rb") as wav:
        pcm = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(np.float32) / 32768
    output, info = model.transcribe(pcm, language=None if args.language == "auto" else args.language,
                                    beam_size=5, vad_filter=args.vad == "True")
    rows = [{"start": row.start, "end": row.end, "text": row.text} for row in output]
    write_json(args.output, {"language": info.language, "language_probability": info.language_probability,
                             "model_load_seconds": loaded - started,
                             "inference_seconds": time.monotonic() - loaded,
                             "segments": rows})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)
    download = commands.add_parser("fetch")
    download.add_argument("url")
    download.add_argument("target", type=Path)
    download.add_argument("sha256")
    download.add_argument("bytes", type=int)
    download.set_defaults(run=fetch)
    local = commands.add_parser("run")
    local.add_argument("engine", choices=["cpp", "faster"])
    local.add_argument("model", type=Path)
    local.add_argument("input", type=Path)
    local.add_argument("output", type=Path)
    local.add_argument("--ffmpeg", required=True, type=Path)
    local.add_argument("--cpp", type=Path)
    local.add_argument("--language", default="auto")
    local.add_argument("--threads", type=int, default=4)
    local.add_argument("--offset-ms", type=int, default=0)
    local.add_argument("--source-id")
    local.add_argument("--cancel-file", type=Path)
    local.add_argument("--timeout", type=float, default=1800)
    local.add_argument("--max-hours", type=float, default=4)
    local.add_argument("--vad", action="store_true")
    local.add_argument("--vad-model", type=Path, help="Silero model path for cpp")
    local.set_defaults(run=transcribe)
    worker = commands.add_parser("_faster")
    for name in ("model", "input", "output"):
        worker.add_argument(name, type=Path)
    worker.add_argument("language")
    worker.add_argument("threads", type=int)
    worker.add_argument("vad")
    worker.set_defaults(run=faster_worker)
    args = parser.parse_args()
    if getattr(args, "engine", None) == "cpp" and not args.cpp:
        parser.error("cpp engine requires --cpp")
    if getattr(args, "engine", None) == "cpp" and args.vad and not args.vad_model:
        parser.error("cpp VAD requires --vad-model")
    try:
        args.run(args)
    except (InterruptedError, KeyboardInterrupt):
        parser.exit(130, "Cancelled\n")
    except (OSError, RuntimeError, ValueError, KeyError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
