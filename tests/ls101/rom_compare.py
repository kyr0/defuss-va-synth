"""Build the pinned reference board and compare two ROMs over identical physical inputs."""

import argparse, hashlib, json, subprocess
from collections import Counter
from pathlib import Path
from panel_cases import cases
from scan_cases import programs

HERE = Path(__file__).resolve().parent
PIN = "650f3ca7ace2f7570725eda9ca46f98e8e4b3d1b"
ORIGINAL = "a84bb1758582dbb800001db3663eaf3fb9d0e25d"
PINS = ("kcv", "range", "random", "gate", "portaOff", "clockReset", "leds")


def digest(p, alg="sha256"):
    return hashlib.new(alg, p.read_bytes()).hexdigest()


def build(source, out):
    if (
        subprocess.check_output(
            ["git", "-C", source, "rev-parse", "HEAD"], text=True
        ).strip()
        != PIN
    ):
        raise ValueError("Wrong Lemus checkout")
    core = source / "machines/sh101/core"
    subprocess.run(
        [
            "c++",
            "-std=c++17",
            "-O2",
            "-I",
            source / "machines",
            HERE / "board.cpp",
            core / "machine.cpp",
            core / "mcs48.cpp",
            "-o",
            out,
        ],
        check=True,
    )


def render(exe, rom, program):
    s = subprocess.check_output([exe, rom], input="\n".join(program) + "\n", text=True)
    records = []
    for row in s.splitlines():
        p = row.split()
        records.append((list(map(int, p[:7])), list(bytes.fromhex(p[7]))))
    if len(records) != program.count("snap"):
        raise ValueError("Missing observation")
    return records


def compare(exe, orig, cand, out, boundary=False, scan=False):
    deltas = Counter()
    results = []
    trace = {}
    for name, p in (programs() if scan else cases()).items():
        if boundary:
            p = [op for x in p for op in (("boundary", x) if x == "snap" else (x,))]
        want = render(exe, orig, p)
        trace[name] = want
        if not cand:
            continue
        got = render(exe, cand, p)
        counts = Counter()
        first = {}
        for i, ((ap, ar), (bp, br)) in enumerate(zip(want, got)):
            for field, a, b in list(zip(PINS, ap, bp)) + [
                (f"ram_{j:02x}", ar[j], br[j]) for j in range(10, 128)
            ]:
                if a != b:
                    counts[field] += 1
                    first.setdefault(
                        field, dict(observation=i, original=a, replacement=b)
                    )
        deltas.update(counts)
        results.append(
            dict(id=name, observations=len(want), differences=dict(counts), first=first)
        )
    summary = dict(
        oracleSha1=digest(orig, "sha1"),
        machineCommit=PIN,
        scenarios=len(trace),
        sampling="every P2 latch"
        if scan
        else "next P2 latch"
        if boundary
        else "elapsed wall time",
        observations=sum(map(len, trace.values())),
        fieldsPerObservation=len(PINS) + 118,
    )
    if cand:
        summary.update(replacementSha256=digest(cand), rows=results, differences=deltas)
    out.write_text(json.dumps(summary, indent=2) + "\n")
    return trace, summary


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--lemus", required=True, type=Path)
    p.add_argument("--reference", required=True, type=Path)
    p.add_argument("--replacement", type=Path)
    p.add_argument("--out", required=True, type=Path)
    p.add_argument("--trace", type=Path)
    p.add_argument(
        "--boundary",
        action="store_true",
        help="observe at the next completed P2 latch after each dwell",
    )
    p.add_argument(
        "--strict", action="store_true", help="fail on any candidate difference"
    )
    p.add_argument(
        "--scans",
        action="store_true",
        help="apply input at known panel frames and compare every latch",
    )
    a = p.parse_args()
    if a.scans and a.boundary:
        p.error("Choose one sampling mode")
    if a.strict and not a.replacement:
        p.error("--strict requires a replacement")
    if digest(a.reference, "sha1") != ORIGINAL:
        p.error("Incorrect reference ROM")
    if a.replacement and (
        a.replacement.stat().st_size != 2048
        or digest(a.replacement, "sha1") == ORIGINAL
    ):
        p.error("Expected an independent 2048-byte replacement")
    a.out.parent.mkdir(parents=True, exist_ok=True)
    exe = (a.out.parent / "board-harness").resolve()
    build(a.lemus.resolve(), exe)
    trace, summary = compare(
        exe, a.reference, a.replacement, a.out, a.boundary, a.scans
    )
    if a.trace:
        a.trace.write_text(json.dumps(trace, separators=(",", ":")))
    print(summary["scenarios"], "scenarios,", summary["observations"], "observations")
    if a.strict and summary["differences"]:
        raise SystemExit(1)
