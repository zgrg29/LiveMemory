"""Generate deterministic timing fixtures from approved local benchmark WAVs."""
import argparse
import math
from pathlib import Path
import struct
import wave

from prototype import write_json

RATE = 16_000


def frames(source):
    with wave.open(str(source), "rb") as audio:
        if (audio.getframerate(), audio.getnchannels(), audio.getsampwidth()) != (RATE, 1, 2):
            raise ValueError("Expected a 16 kHz, mono, 16-bit PCM WAV")
        return audio.readframes(audio.getnframes())


def save(path, data):
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        for chunk in data:
            wav.writeframes(chunk)


def fixtures(root, sources):
    root.mkdir(parents=True, exist_ok=True)
    clips = [frames(path) for path in sources]
    positions = (3, 25, 61, 121, 177)
    cursor = 0
    lengths = []
    chunks = []
    for index, seconds in enumerate(positions):
        start = seconds * RATE
        clip = clips[index % len(clips)]
        chunks += [bytes((start - cursor) * 2), clip]
        length = len(clip) // 2
        cursor = start + length
        lengths.append({"placement_start_ms": seconds * 1000,
                        "placement_end_ms": round(cursor * 1000 / RATE),
                        "clip": sources[index % len(sources)].name})
    chunks.append(bytes((195 * RATE - cursor) * 2))
    save(root / "long.wav", chunks)
    save(root / "silence.wav", [bytes(12 * RATE * 2)])
    tone = b"".join(struct.pack("<h", round(1700 * math.sin(2 * math.pi * (330 + 110 * (i // RATE % 4))
                                                           * i / RATE)))
                    for i in range(RATE * 12))
    save(root / "tone.wav", [tone])
    save(root / "mixed.wav", [part for clip in clips for part in (bytes(2 * RATE * 2), clip)])
    write_json(root / "placements.json", lengths)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("clips", type=Path, nargs="+")
    args = parser.parse_args()
    fixtures(args.directory, args.clips)
