"""Observe the unmodified board on the original ROM or compare it to a new 2 KiB program."""
import argparse
import base64
import collections
import hashlib
import json
from pathlib import Path
import subprocess
import statistics
import tempfile
import zlib
from scenarios import cases, pattern

from source import HERE, REV, SHA1, reference_source

RATE = 48000
TOLERANCE_FRAMES = 96  # 2 ms: an original 1.8 ms IRQ plus 0.2 ms of work.
# These nibbles have observed roles in the original. Some prefetch/display state is
# phase-dependent, so their address-compatibility results are reported separately from I/O.
OBSERVED_RAM = {
    0x05: "track", 0x06: "mode", 0x0a: "pitch", 0x0b: "flags",
    0x13: "barHigh", 0x14: "barLow", 0x15: "trackCopy15", 0x25: "trackCopy25",
    0x1d: "selectedPattern", 0x1e: "selectedChainSpan", 0x1f: "selectedTranspose",
    0x2c: "nextStep", 0x2d: "playingPattern", 0x2e: "playingChainSpan", 0x2f: "playingTranspose",
    0x3c: "previousStep", 0x3d: "prefetchedPattern", 0x3e: "prefetchedChainSpan", 0x3f: "prefetchedTranspose",
}



def sha256(data):
    return hashlib.sha256(data).hexdigest()


def build(lemus, exe):
    core = reference_source(lemus)
    subprocess.run(["c++", "-std=c++17", "-O2", "-I", core, HERE / "board.cpp",
                    core / "machine.cpp", core / "ucom43.cpp", "-o", exe], check=True)


def trace(exe, rom, program, rate=RATE):
    text = subprocess.check_output([exe, rom, str(rate)], text=True, input="\n".join(program)+"\n")
    result = {"strobe": [], "gate": [], "slide": [], "mark": []}
    for line in text.splitlines():
        fields = line.split()
        record = [int(x) for x in (fields[1:-2] if fields[0] == "mark" else fields[1:])]
        if fields[0] == "mark":
            if len(fields[-1]) != 3072 or len(fields[-2]) != 128: raise ValueError("short RAM read")
            record.extend(fields[-2:])
        result[fields[0]].append(record)
    if len(result["mark"]) != program.count("mark"): raise ValueError("missing observation")
    return result


def edge_comparison(golden, actual, tolerance=TOLERANCE_FRAMES):
    # Compare values and transition times independently. Matching two silent streams is
    # vacuous; the report retains their transition counts and the active-case counts.
    out = {}
    for kind in ("strobe", "gate", "slide"):
        r, c = golden[kind], actual[kind]
        values = [v[1:] for v in r] == [v[1:] for v in c]
        peak = max((abs(a[0]-b[0]) for a,b in zip(r,c)), default=0) if values else None
        row = dict(reference=len(r), candidate=len(c), values=values, maxDeltaFrames=peak,
                   within2ms=peak is not None and peak <= tolerance)
        if not values:
            i=next((i for i,(a,b) in enumerate(zip(r,c)) if a[1:]!=b[1:]), min(len(r),len(c)))
            row["firstDifferent"] = dict(index=i, reference=r[i] if i<len(r) else None,
                                         candidate=c[i] if i<len(c) else None)
        out[kind] = row
    return out


def signed_edge_comparison(golden, actual, tolerance):
    comparison = edge_comparison(golden, actual, tolerance)
    for kind, check in comparison.items():
        if check["values"]:
            deltas = [a[0]-r[0] for r,a in zip(golden[kind], actual[kind])]
            check["signedDeltaFrames"] = dict(min=min(deltas), max=max(deltas)) if deltas else None
            check["earlyBeyond2ms"] = sum(d < -tolerance for d in deltas)
            check["lateBeyond2ms"] = sum(d > tolerance for d in deltas)
    return comparison


def rescale_ticks(program, rate):
    if rate % RATE: raise ValueError("The diagnostic rate must be a multiple of the stimulus rate")
    scale = rate // RATE
    return [f"ticks {int(command[6:]) * scale}" if command.startswith("ticks ") else command for command in program]


def behavior(golden, actual):
    out = edge_comparison(golden, actual)
    pins = leds = track = pattern = any_ram = 0
    addresses = set()
    internal = {f"{i:02x}": 0 for i in OBSERVED_RAM}
    first = {}
    for a,b in zip(golden["mark"], actual["mark"], strict=True):
        if a[0] != b[0]: raise ValueError("misaligned stimulus")
        pins += a[1:5] != b[1:5]
        leds += a[5]!=b[5]
        for name, expected, actual_value in (("pins", a[1:5], b[1:5]), ("leds", a[5], b[5])):
            if expected != actual_value and name not in first:
                first[name] = dict(frame=a[0], expected=expected, actual=actual_value)
        for i in OBSERVED_RAM:
            internal[f"{i:02x}"] += a[-2][i] != b[-2][i]
        track += a[-1][:1024] != b[-1][:1024]
        pattern += a[-1][1024:] != b[-1][1024:]
        if a[-1] != b[-1]:
            any_ram += 1
            changed = [i for i, (x,y) in enumerate(zip(a[-1],b[-1])) if x!=y]
            addresses.update(changed)
            if "ram" not in first:
                addr = changed[0]
                first["ram"] = dict(frame=a[0], address=addr, expected=int(a[-1][addr],16), actual=int(b[-1][addr],16))
    out["snapshots"] = dict(count=len(golden["mark"]), pinMismatches=pins, ledMismatches=leds,
                            ic5Mismatches=track, patternMismatches=pattern, externalRamMismatches=any_ram,
                            differentRamAddresses=sorted(addresses), internalRamMismatches=internal, firstDifference=first)
    return out


def pin_programs():
    # 384 kHz resolves each 8.8 µs machine cycle with at least three samples.
    groups = {
        "ordinary": [(0,0,0),(2,0,0),(4,4,0),(9,2,0)],
        "slide-to-plain": [(0,8,0),(2,0,0),(4,0,0),(9,0,0)],
        "slide-to-rest": [(0,8,0),(2,8,0),(0,0,2),(9,0,0)],
        "long-slide": [(0,8,0),(2,8,0),(4,8,0),(9,8,0)],
        "ties": [(0,4,0),(0,0,1),(0,0,1),(0,0,2),(7,0,0)],
    }
    programs = {}
    for name, steps in groups.items():
        for triplet in (False, True):
            key = f"{name}-{'triplet' if triplet else 'straight'}"
            programs[key] = [pattern(0,0,0,steps,triplet), "bpm 120", "reset", "capture 1",
                              "ticks 76800", "run 1", "ticks 393216", "run 0", "ticks 30720"]
    return programs


def short_pulses(trace_rows):
    # A short PI1 high pulse strobes the note/accent latches on ordinary attacks.
    # A short low within a sustained slide clocks in its next note.
    def width(level):
        deltas = [b[0]-a[0] for a,b in zip(trace_rows,trace_rows[1:])
                  if a[1] == level and b[1] != level and b[0]-a[0] < 77]  # 200 µs
        return dict(count=len(deltas), minimumFrames=min(deltas), medianFrames=statistics.median(deltas),
                    maximumFrames=max(deltas)) if deltas else dict(count=0)
    return dict(high=width(1), low=width(0))


def pin_suite(exe, original, candidate, fixtures):
    rows = {}
    for name, program in pin_programs().items():
        if original:
            live = trace(exe, original, program, 384000)
            fixtures[name] = {k:v for k,v in live.items() if k != "mark"}
        if candidate:
            observed = trace(exe, candidate, program, 384000)
            cmp = edge_comparison(fixtures[name], observed, tolerance=768)
            cmp["referencePulses"] = short_pulses(fixtures[name]["slide"])
            cmp["candidatePulses"] = short_pulses(observed["slide"])
            cmp["pulseWidthsMatch"] = all(
                a["count"] == b["count"] and (not a["count"] or all(abs(a[k]-b[k]) <= 1
                    for k in ("minimumFrames", "medianFrames", "maximumFrames")))
                for level in ("high", "low")
                for a,b in [(cmp["referencePulses"][level], cmp["candidatePulses"][level])])
            rows[name] = cmp
    summary = dict(rate=384000, scenarios=len(rows), toleranceFrames=768,
                   matchedEventValues=sum(all(r[k]["values"] for k in ("strobe","gate","slide")) for r in rows.values()),
                   matchedEventTiming=sum(all(r[k]["within2ms"] for k in ("strobe","gate","slide")) for r in rows.values()),
                   matchedPulseWidths=sum(r["pulseWidthsMatch"] for r in rows.values()),
                   widthToleranceFrames=1, cases=rows)
    return summary


def family(name):
    for prefix in ("track-boundaries", "track-insert", "track-delete", "pitch-review",
                   "live-selector", "live-transpose", "pattern-chain", "tap-rhythm", "din-start"):
        if name.startswith(prefix): return prefix
    if name.startswith("track-"): return "track-write" if "write" in name else "track-resident"
    return name.split("-")[0]


def family_counts(rows):
    counts = {}
    for name, row in rows.items():
        group = counts.setdefault(family(name), dict(scenarios=0, passed=0, busValuesMatch=0, busTimingMatches=0,
                                                     snapshots=0, pinMatches=0, ledMatches=0, allExternalRamMatches=0))
        group["scenarios"] += 1
        group["passed"] += row["pass"]
        group["busValuesMatch"] += all(row[k]["values"] for k in ("strobe", "gate", "slide"))
        group["busTimingMatches"] += all(row[k]["within2ms"] for k in ("strobe", "gate", "slide"))
        snap = row["snapshots"]
        group["snapshots"] += snap["count"]
        group["pinMatches"] += snap["count"] - snap["pinMismatches"]
        group["ledMatches"] += snap["count"] - snap["ledMismatches"]
        group["allExternalRamMatches"] += snap["count"] - snap["externalRamMismatches"]
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lemus",type=Path,help="optional upstream checkout or directory of pinned core sources")
    parser.add_argument("--original",type=Path,help="private original µPD650C-133 image, for live differential replay or fixture capture")
    parser.add_argument("--candidate",type=Path)
    parser.add_argument("--capture",type=Path,help="write a behavioral fixture; requires --original")
    parser.add_argument("--report",type=Path)
    parser.add_argument("--only",action="append",default=[],help="scenario-name substring; repeatable")
    parser.add_argument("--strict",action="store_true",help="exit 1 when any scenario or sub-cycle pulse-width check fails")
    args = parser.parse_args()
    if not args.capture and not args.candidate: parser.error("Pass --candidate or --capture")
    if args.capture and (not args.original or args.only): parser.error("Full original runs only for capture")
    candidate = args.candidate.read_bytes() if args.candidate else None
    original = args.original.read_bytes() if args.original else None
    if original is not None and hashlib.sha1(original).hexdigest()!=SHA1:
        parser.error("Incorrect original controller image")
    if candidate is not None and len(candidate)!=2048: parser.error("Expected a 2048-byte candidate")
    programs = cases()
    stimulus = sha256(json.dumps(programs,sort_keys=True).encode())
    gold = {}
    pin_fixtures = {}
    if not args.original:
        fixture = json.loads((HERE/"controller-fixture.json").read_text())
        if fixture["stimulusSha256"]!=stimulus: raise ValueError("Fixture stimulus mismatch")
        gold = json.loads(zlib.decompress(base64.b64decode(fixture["traces"])))
        if not args.only:
            if fixture["pinStimulusSha256"] != sha256(json.dumps(pin_programs(),sort_keys=True).encode()):
                raise ValueError("High-rate fixture stimulus mismatch")
            pin_fixtures = fixture["pinTraces"]
    rows = {}
    totals = collections.Counter()
    internal_totals = collections.Counter()
    with tempfile.TemporaryDirectory() as work:
        exe = Path(work)/"board"
        build(args.lemus, exe)
        candidate_file, original_file = Path(work)/"candidate.bin", Path(work)/"reference.bin"
        if candidate is not None: candidate_file.write_bytes(candidate)
        if original is not None: original_file.write_bytes(original)
        for name, program in programs.items():
            if args.only and not any(q in name for q in args.only): continue
            if args.original: gold[name] = trace(exe, original_file, program)
            if args.candidate:
                obs = behavior(gold[name], trace(exe, candidate_file, program))
                rows[name] = obs
                totals["scenarios"] += 1
                for field in ("strobe","gate","slide"):
                    event = obs[field]
                    totals[field+"ActiveReferenceCases"] += event["reference"]>0
                    totals[field+"ActiveValueMatchCases"] += event["reference"]>0 and event["values"]
                    totals[field+"ActiveTimingMatchCases"] += event["reference"]>0 and event["within2ms"]
                    totals[field+"ValueMatchCases"] += event["values"]
                    totals[field+"TimingMatchCases"] += event["within2ms"]
                snap = obs["snapshots"]
                totals["snapshots"] += snap["count"]
                internal_totals.update(snap["internalRamMismatches"])
                for key in ("pinMismatches","ledMismatches","ic5Mismatches","patternMismatches"):
                    totals[key] += snap[key]
                passed = all(obs[k]["within2ms"] for k in ("strobe","gate","slide")) and not any(
                    snap[k] for k in ("pinMismatches","ledMismatches","ic5Mismatches","patternMismatches"))
                obs["pass"] = passed
                totals["pass"] += passed
        pin_result = None if args.only else pin_suite(exe, original_file if original else None,
                                                    candidate_file if candidate else None, pin_fixtures)
        workflows = primary_pins = None
        if args.candidate and not args.only:
            from time_workflows import evaluate
            from primary_pins import measure
            workflows = evaluate(exe, original_file if original else None, candidate_file)
            primary_pins = measure(exe, original_file if original else None, candidate_file)
    if args.capture:
        packed = zlib.compress(json.dumps(gold,separators=(",",":")).encode(),9)
        args.capture.write_text(json.dumps(dict(schema=1, lemus=REV, originalSha1=SHA1,
            sampleRate=RATE, stimulusSha256=stimulus, encoding="zlib+base64 JSON. Pin edges, LEDs, external and internal RAM. No instruction stream.",
            cases=len(gold),traces=base64.b64encode(packed).decode(),
            pinStimulusSha256=sha256(json.dumps(pin_programs(),sort_keys=True).encode()),
            pinTraces=pin_fixtures),indent=2)+"\n")
    if args.candidate:
        if not rows: raise ValueError("No matching scenarios")
        report = dict(schema=1,lemus=REV,originalSha1=SHA1,candidateSha256=sha256(candidate),
                      stimulusSha256=stimulus, sampleRate=RATE,timingToleranceFrames=TOLERANCE_FRAMES,
                      golden="live original" if args.original else "captured original", totals=dict(totals), families=family_counts(rows),
                      internalRam={f"{i:02x}": dict(observedRole=label,
                          matched=totals["snapshots"]-internal_totals[f"{i:02x}"], total=totals["snapshots"])
                          for i, label in OBSERVED_RAM.items()},scenarios=rows, highRate=pin_result,
                      timeWorkflows=workflows,primaryPins384k=primary_pins)
        if args.report:
            args.report.parent.mkdir(parents=True,exist_ok=True)
            args.report.write_text(json.dumps(report,indent=2)+"\n")
        print(json.dumps(dict(totals)))
        if args.strict and (totals["pass"] != totals["scenarios"] or
                           (pin_result and min(pin_result["matchedEventTiming"], pin_result["matchedPulseWidths"]) != pin_result["scenarios"]) or
                           (primary_pins and primary_pins["matchedEventTiming"] != primary_pins["scenarios"]) or
                           (workflows and (workflows["passed"] != workflows["scenarios"] or
                            workflows["recordingPins384k"]["matchedEventTiming"] != workflows["recordingPins384k"]["scenarios"]))): return 1
    return 0


if __name__=="__main__":
    raise SystemExit(main())
