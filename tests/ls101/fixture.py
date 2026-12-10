"""Generate compact pin/RAM observations for the redistributable, ROM-free WASM regression test."""

import argparse, base64, json, zlib
from pathlib import Path
from scan_cases import programs
from rom_compare import build, digest, render, ORIGINAL, PIN


def make(lemus, reference, output):
    if digest(reference, "sha1") != ORIGINAL:
        raise ValueError("Incorrect reference ROM")
    exe = Path("output/controller/board-harness").resolve()
    exe.parent.mkdir(parents=True, exist_ok=True)
    build(lemus.resolve(), exe)
    rows = []
    for name, p in programs().items():
        trace = render(exe, reference, p)
        values = b"".join(bytes(pins + ram[10:]) for pins, ram in trace)
        rows.append(
            dict(
                name=name,
                inputs=p,
                bytesPerObservation=125,
                observations=len(trace),
                expected=base64.b64encode(zlib.compress(values, 9)).decode("ascii"),
            )
        )
    output.write_text(
        json.dumps(
            dict(referenceSHA1=ORIGINAL, machineCommit=PIN, rows=rows),
            separators=(",", ":"),
        )
        + "\n"
    )


if __name__ == "__main__":
    a = argparse.ArgumentParser(description=__doc__)
    for name in ("lemus", "reference", "output"):
        a.add_argument("--" + name, required=True, type=Path)
    args = a.parse_args()
    make(args.lemus, args.reference, args.output)
