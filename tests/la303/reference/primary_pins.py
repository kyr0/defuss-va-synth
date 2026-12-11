"""Replay the complete existing panel/clock battery at 384 kHz and compare physical pins."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import tempfile
import zlib

from controller import build, rescale_ticks, sha256, signed_edge_comparison, trace
from scenarios import cases
from source import HERE, REV, SHA1

RATE = 384000
TOLERANCE = RATE // 500
FIXTURE = HERE/"primary-pins-fixture.json"


def measure(exe, original=None, candidate=None, capture=None):
    programs = {name: rescale_ticks(program, RATE) for name, program in cases().items()}
    stimulus = sha256(json.dumps(programs, sort_keys=True).encode())
    if original and hashlib.sha1(original.read_bytes()).hexdigest() != SHA1:
        raise ValueError("This capture requires the original D650C-133")
    if capture:
        if not original: raise ValueError("Capture requires the original controller")
        original_hash = sha256(original.read_bytes())
        pins = {}
    else:
        fixture = json.loads(FIXTURE.read_text())
        if (fixture["lemus"], fixture["originalSha1"], fixture["rate"], fixture["stimulusSha256"]) != (REV, SHA1, RATE, stimulus):
            raise ValueError("High-rate primary fixture metadata mismatch")
        original_hash = fixture["originalSha256"]
        if original and sha256(original.read_bytes()) != original_hash:
            raise ValueError("The live original differs from the original used for capture")
        pins = json.loads(zlib.decompress(base64.b64decode(fixture["traces"])))
    rows = {}
    for name, program in programs.items():
        if original:
            observed = trace(exe, original, program, RATE)
            observed.pop("mark")
            if not capture and observed != pins[name]:
                raise ValueError(f"{name}: live original disagrees with captured 384 kHz events")
            pins[name] = observed
        if candidate:
            actual = trace(exe, candidate, program, RATE)
            rows[name] = signed_edge_comparison(pins[name], actual, TOLERANCE)
    if capture:
        packed = zlib.compress(json.dumps(pins, separators=(",",":")).encode(), 9)
        capture.write_text(json.dumps(dict(schema=1, lemus=REV, rate=RATE, originalSha1=SHA1,
            originalSha256=original_hash, stimulusSha256=stimulus, cases=len(programs),
            traces=base64.b64encode(packed).decode()), indent=2)+"\n")
    by_pin = {}
    for kind in ("strobe", "gate", "slide"):
        checks = [row[kind] for row in rows.values()]
        by_pin[kind] = dict(referenceEvents=sum(x["reference"] for x in checks),
                           candidateEvents=sum(x["candidate"] for x in checks),
                           valueMatchedCases=sum(x["values"] for x in checks),
                           timingMatchedCases=sum(x["within2ms"] for x in checks))
    active = [row for row in rows.values() if any(x["reference"] for x in row.values())]
    return dict(rate=RATE, toleranceFrames=TOLERANCE, lemus=REV, originalSha1=SHA1, originalSha256=original_hash,
                candidateSha256=sha256(candidate.read_bytes()) if candidate else None, stimulusSha256=stimulus,
                activeReferenceCases=len(active), activeValueMatchedCases=sum(all(x["values"] for x in row.values()) for row in active),
                scenarios=len(rows), matchedEventValues=sum(all(x["values"] for x in row.values()) for row in rows.values()),
                matchedEventTiming=sum(all(x["within2ms"] for x in row.values()) for row in rows.values()),
                byPin=by_pin, cases=rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lemus",type=Path)
    parser.add_argument("--original",type=Path)
    parser.add_argument("--candidate",type=Path)
    parser.add_argument("--capture",type=Path)
    parser.add_argument("--report",type=Path)
    parser.add_argument("--strict",action="store_true")
    args = parser.parse_args()
    if not args.candidate and not args.capture: parser.error("Pass --candidate or --capture")
    if args.capture and not args.original: parser.error("Capture requires the original controller")
    if args.candidate and args.candidate.stat().st_size != 2048: parser.error("Expected a 2048-byte controller")
    with tempfile.TemporaryDirectory() as work:
        exe = Path(work)/"board"
        build(args.lemus, exe)
        report = measure(exe, args.original, args.candidate, args.capture)
    if args.report:
        args.report.parent.mkdir(parents=True,exist_ok=True)
        args.report.write_text(json.dumps(report,indent=2)+"\n")
    if args.candidate:
        print(f"{report['matchedEventValues']}/{report['scenarios']} match all 384 kHz pin values, "
              f"{report['matchedEventTiming']} within 2 ms")
    return int(args.strict and report["matchedEventTiming"] != report["scenarios"])


if __name__ == "__main__": raise SystemExit(main())
