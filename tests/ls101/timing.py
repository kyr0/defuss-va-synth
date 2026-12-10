"""Measure panel scan periods and gate-edge latency in real 400 kHz machine cycles."""

import argparse, json, statistics, subprocess
from pathlib import Path
from rom_compare import build, digest, ORIGINAL, PIN


def examine(exe, rom):
    result = {}
    for note in range(32):
        inputs = ["new", "boot", "ms 30", "boundary", "time"]

        def scan(n):
            for _ in range(n):
                inputs.extend(["boundary", "time"])

        scan(8)
        inputs += [f"key {note} 1"]
        scan(8)
        inputs += [f"key {note} 0"]
        scan(8)
        rows = [
            list(map(int, r.split()))
            for r in subprocess.check_output(
                [exe, rom], input="\n".join(inputs) + "\n", text=True
            ).splitlines()
        ]

        def first(start, end, on):
            return next(
                rows[i][0] - rows[start][0]
                for i in range(start + 1, end + 1)
                if bool(~rows[i][1] & 128) == on
            )

        result[note] = dict(
            idle=rows[8][0] - rows[7][0],
            held=rows[16][0] - rows[15][0],
            onset=first(8, 16, True),
            release=first(16, 24, False),
        )
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for o in ("lemus", "reference", "replacement", "out"):
        p.add_argument("--" + o, required=True, type=Path)
    a = p.parse_args()
    if digest(a.reference, "sha1") != ORIGINAL:
        p.error("Incorrect reference ROM")
    a.out.parent.mkdir(parents=True, exist_ok=True)
    exe = a.out.parent / "timing-board"
    build(a.lemus.resolve(), exe)
    original = examine(exe, a.reference)
    candidate = examine(exe, a.replacement)
    ranges = {}
    for feature in original[0]:
        delta = [(candidate[k][feature] - original[k][feature]) / 400 for k in original]
        ranges[feature] = {
            "minDeltaMs": min(delta),
            "maxDeltaMs": max(delta),
            "medianDeltaMs": statistics.median(delta),
        }
    a.out.write_text(
        json.dumps(
            dict(
                cycleHz=400000,
                machineCommit=PIN,
                unit="machine cycles",
                reference=original,
                replacement=candidate,
                summary=ranges,
            ),
            indent=2,
        )
        + "\n"
    )
    print(ranges)
