"""Create an isolated FLEURS benchmark and score unmodified recognizer outputs."""
import argparse
import concurrent.futures
import json
from pathlib import Path
import re
import subprocess
import tarfile
import sys
import unicodedata
import urllib.request

from prototype import digest, write_json

CONFIGS = {"zh": "cmn_hans_cn", "ja": "ja_jp", "en": "en_us"}
TOOL = Path(__file__).with_name("prototype.py").resolve()


def corpus(root, count, revision):
    root.mkdir(parents=True, exist_ok=True)
    def extract(item):
        language, config = item
        source = f"https://huggingface.co/datasets/google/fleurs/resolve/{revision}/data/{config}"
        with urllib.request.urlopen(f"{source}/test.tsv", timeout=45) as response:
            reference = {record[1]: (int(record[0]), record[2])
                         for line in response.read().decode("utf-8").splitlines()
                         if len(record := line.split("\t")) >= 3}
        rows = []
        with urllib.request.urlopen(f"{source}/audio/test.tar.gz", timeout=60) as response:
            with tarfile.open(fileobj=response, mode="r|gz") as archive:
                for entry in archive:
                    name = Path(entry.name).name
                    if not entry.isfile() or name not in reference or entry.size > 8 * 1024 * 1024:
                        continue
                    path = root / f"{language}-{len(rows)}.wav"
                    path.write_bytes(archive.extractfile(entry).read())
                    corpus_id, transcript = reference[name]
                    rows.append({"file": path.name, "sha256": digest(path), "language": language,
                                 "corpus_id": corpus_id, "archive_name": name,
                                 "revision": revision, "reference": transcript})
                    if len(rows) == count:
                        return rows
        raise ValueError(f"Missing audio in {config}")
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        rows = [row for group in pool.map(extract, CONFIGS.items()) for row in group]
    write_json(root / "corpus.json", rows)


def tokens(value, language):
    cleaned = unicodedata.normalize("NFKC", value).casefold()
    if language == "en":
        return re.findall(r"[^\W_]+", cleaned, flags=re.UNICODE)
    return [c for c in cleaned if unicodedata.category(c)[0] in {"L", "M", "N"}]


def distance(expected, actual):
    previous = list(range(len(actual) + 1))
    for index, left in enumerate(expected, 1):
        current = [index]
        for column, right in enumerate(actual, 1):
            current.append(min(previous[column] + 1, current[-1] + 1,
                               previous[column - 1] + (left != right)))
        previous = current
    return previous[-1]


def benchmark(args):
    args.output.mkdir(parents=True, exist_ok=True)
    rows = json.loads((args.corpus / "corpus.json").read_text(encoding="utf-8"))
    results = []
    for row in rows:
        path = args.corpus / row["file"]
        if digest(path) != row["sha256"]:
            raise ValueError(f"Unexpected corpus hash: {path.name}")
        output = args.output / (path.stem + ".json")
        command = [sys.executable, TOOL, "run", args.engine, args.model, path, output,
                   "--ffmpeg", args.ffmpeg, "--language", row["language"],
                   "--threads", str(args.threads)]
        if args.cpp:
            command += ["--cpp", args.cpp]
        subprocess.run(command, check=True)
        data = json.loads(output.read_text(encoding="utf-8"))
        recognized = " ".join(segment["original_text"] for segment in data["segments"])
        expected = tokens(row["reference"], row["language"])
        actual = tokens(recognized, row["language"])
        results.append({**row, "recognized": recognized, "edits": distance(expected, actual),
                        "reference_units": len(expected), "duration_ms": data["duration_ms"],
                        "recognition": data["recognition"], "segments": len(data["segments"])})
    summary = {}
    for language in CONFIGS:
        group = [row for row in results if row["language"] == language]
        if not group:
            continue
        edits = sum(row["edits"] for row in group)
        units = sum(row["reference_units"] for row in group)
        wall = sum(row["recognition"]["wall_seconds"] for row in group)
        duration = sum(row["duration_ms"] for row in group) / 1000
        summary[language] = {"clips": len(group), "edits": edits, "units": units,
                             "error_rate": edits / units, "rtf": wall / duration,
                             "wall_seconds": wall, "audio_seconds": duration,
                             "peak_working_set_bytes": max(row["recognition"]["peak_working_set_bytes"]
                                                           or 0 for row in group)}
    write_json(args.output / "summary.json", {"summary": summary, "clips": results})
    print(json.dumps(summary, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)
    get = commands.add_parser("corpus")
    get.add_argument("directory", type=Path)
    get.add_argument("--count", type=int, default=3)
    get.add_argument("--revision", required=True)
    run = commands.add_parser("score")
    run.add_argument("engine", choices=["cpp", "faster"])
    for name in ("model", "corpus", "output"):
        run.add_argument(name, type=Path)
    run.add_argument("--ffmpeg", type=Path, required=True)
    run.add_argument("--cpp", type=Path)
    run.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()
    if hasattr(args, "directory"):
        if args.count < 1 or not re.fullmatch(r"[0-9a-f]{40}", args.revision):
            parser.error("Corpus requires positive count and an exact commit SHA")
        corpus(args.directory, args.count, args.revision)
    else:
        benchmark(args)


if __name__ == "__main__":
    main()
