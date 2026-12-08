"""Score complete browser runs with the same reference and normalization as S1."""
import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "speech-s1"))
from benchmark import distance, tokens


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("corpus", type=Path)
    parser.add_argument("report", type=Path)
    args = parser.parse_args()
    references = {
        clip["sha256"]: clip for clip in json.loads(args.corpus.read_text(encoding="utf-8"))
    }
    report = json.loads(args.report.read_text(encoding="utf-8-sig"))
    groups = {}
    current, results, errors, input_ended = None, {}, [], False
    for event in report["records"]:
        match event["type"]:
            case "input":
                current, results, errors, input_ended = event, {}, [], False
            case "input-ended" if current:
                input_ended = True
            case "result" if current:
                results[event["index"]] = event["text"]
            case "error" if current:
                errors.append(event["code"])
            case "finished" if current:
                clip = references.get(current["sha256"])
                if clip:
                    language = clip["language"]
                    key = ("local" if current["local"] else "cloud", language)
                    group = groups.setdefault(key, {})
                    actual = " ".join(results[index] for index in sorted(results))
                    expected = tokens(clip["reference"], language)
                    edits = distance(expected, tokens(actual, language))
                    group[clip["file"]] = {
                        "edits": edits, "tokens": len(expected),
                        "seconds": (event["atMs"] - current["atMs"]) / 1000,
                        "duration": current["duration"],
                        "complete": bool(actual.strip()) and input_ended and not errors
                        and event["reason"] == "end",
                        "errors": errors,
                    }
                current = None
    for (mode, language), clips in sorted(groups.items()):
        rows = list(clips.values())
        print(mode, language, json.dumps(clips, ensure_ascii=False))
        if len(rows) != 3 or not all(row["complete"] for row in rows):
            print("  S1 aggregate unavailable: need three completed clips")
            continue
        edits = sum(row["edits"] for row in rows)
        units = sum(row["tokens"] for row in rows)
        seconds = sum(row["seconds"] for row in rows)
        duration = sum(row["duration"] for row in rows)
        print(f"  {edits}/{units} ({edits / units:.1%}), {seconds:.2f} s, RTF {seconds / duration:.2f}")


if __name__ == "__main__":
    main()
