"""Directed TIME-mode regressions independent of the frozen main controller battery."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import tempfile
import zlib

from scenarios import ACCENT, CLEAR, FUNCTION, TAP, TIME, WHITE, key, pattern, press, start, wait
from source import HERE, REV, SHA1

FIXTURE = HERE/"time-workflows-fixture.json"
PIN_RATE = 384000


def cases():
    pitch = [0,2,4,5,7,9,11,12]
    data = [(q,4 if i in (0,3) else 0,0) for i,q in enumerate(pitch)]
    review = [(2,0,0),(0,0,1),(0,0,2),(7,4,0)]
    rows = {}

    def add(name, program, notes, flags, address=0x400):
        rows[name] = dict(program=program, sourceNotes=notes, sourceFlags=flags, address=address)

    def tapped(count):
        result = []
        for _ in range(count):
            result += key(TAP, True, 60) + ["mark"] + key(TAP, False, 60) + ["mark"]
        return result

    base = [pattern(0,0,0,review), *start(3), *press(TIME), "mark"]
    add("review-note-tie-rest", base + tapped(6), "22f7efffffffffff", "8004000000000000")
    add("review-interrupt-and-restart", base + tapped(2) + press(FUNCTION) + ["mark"] +
        press(TIME) + tapped(4), "22f7efffffffffff", "8004000000000000")
    # Select group II, B, slot 4; start with a REST, then review two tied pitches.
    other = [(0,0,2),(4,5,0),(0,0,1),(0,0,1),(9,2,0)]
    offset = 0x730
    boot = [pattern(1,1,3,other,True), *start(3,2), *press(16), *press(WHITE[3])]
    add("review-group-two-triplet", boot + press(TIME) + ["mark"] + tapped(6),
        "f4449efffffffffd", "0dd5200000000000", offset)

    def armed(steps, triplet=False):
        return [pattern(0,0,0,steps,triplet), *start(3), "run 1", *wait(90), "mark",
                *key(CLEAR,1,80), "mark", *key(CLEAR,0,90), "mark"]

    stop = ["run 0", *wait(200), "mark"]
    notes, flags = "024579bcefffffff", "4004000000000000"
    ordinary = [*wait(160), "mark", *key(TAP,1,270), "mark", *key(TAP,0,100), "mark",
                *key(TAP,1,58), "mark", *key(TAP,0,180), "mark", *key(TAP,1,85), "mark",
                *key(TAP,0,190), "mark", *wait(1400), "mark"]
    add("record-tap-and-held-tie", armed(data)+ordinary+stop, notes, flags)
    add("record-clear-without-taps", armed(data)+wait(1450)+["mark"]+stop, notes, flags)
    plain = [(q,0,0) for q in pitch]
    for sustain in (False,True):
        seq = [*armed(plain), *wait(45), f"key 0 {int(sustain)}", *wait(45),
               *key(TAP,1,40), "mark", *key(TAP,0,350), "mark",
               *key(TAP,1,45), "mark", *key(TAP,0,200), "mark", "key 0 0", *wait(550), *stop]
        add("record-white-key-sustain" if sustain else "record-short-taps", seq, notes, "0"*16)
    add("record-triplet", armed(data,True)+ordinary+stop, "024579bceffffffd", flags)
    return rows


def summary(trace, address):
    checkpoints = []
    for frame, dac, accent, slide, gate, leds, internal, ram in trace["mark"]:
        checkpoints.append(dict(frame=frame, leds=leds, dac=dac, accent=accent, slide=slide, gate=gate,
                                pitchRow=ram[address:address+16], flagRow=ram[address+128:address+144],
                                bufferPitch=ram[0x270:0x280][::-1], bufferFlags=ram[0x2f0:0x300][::-1]))
    return dict(checkpoints=checkpoints, metronomeStrobes=[edge[0] for edge in trace["strobe"] if edge[1] == 63])


def recording_pins(stimuli, exe, original, candidate, capture, golden):
    from controller import rescale_ticks, sha256, signed_edge_comparison, trace

    programs = {name: rescale_ticks(case["program"], PIN_RATE)
                for name, case in stimuli.items() if name.startswith("record-")}
    digest = sha256(json.dumps(programs, sort_keys=True).encode())
    if not capture and golden["recordingPinStimulusSha256"] != digest:
        raise ValueError("High-rate recording fixture describes other inputs")
    pins = {} if capture else golden["recordingPinTraces"]
    rows = {}
    tolerance = PIN_RATE // 500
    for name, program in programs.items():
        if original:
            live = trace(exe, original, program, PIN_RATE)
            live.pop("mark")
            if not capture and live != pins[name]:
                raise ValueError(f"{name}: 384 kHz pin fixture disagrees with original")
            pins[name] = live
        if candidate:
            actual = trace(exe, candidate, program, PIN_RATE)
            rows[name] = signed_edge_comparison(pins[name], actual, tolerance)
    results = dict(rate=PIN_RATE, toleranceFrames=tolerance, stimulusSha256=digest, originalSha1=SHA1,
                   candidateSha256=sha256(candidate.read_bytes()) if candidate else None,
                   scenarios=len(rows), matchedEventValues=sum(all(k["values"] for k in row.values()) for row in rows.values()),
                   matchedEventTiming=sum(all(k["within2ms"] for k in row.values()) for row in rows.values()), cases=rows)
    return results, pins


def evaluate(exe, original=None, candidate=None, capture=None):
    from controller import behavior, sha256, trace

    stimuli = cases()
    digest = sha256(json.dumps(stimuli,sort_keys=True).encode())
    golden = {} if capture else json.loads(FIXTURE.read_text())
    if not capture:
        if golden["stimulusSha256"] != digest: raise ValueError("TIME workflow fixture describes other inputs")
        fixture = json.loads(zlib.decompress(base64.b64decode(golden["traces"])))
    else:
        fixture = {}
    rows = {}
    for name, info in stimuli.items():
        program, address = info["program"], info["address"]
        if original:
            live = trace(exe,original,program)
            # Original source pattern is checked independently of subsequent editing.
            first = live["mark"][0][-1]
            if (first[address:address+16],first[address+128:address+144]) != (info["sourceNotes"],info["sourceFlags"]):
                raise ValueError(f"{name}: source pattern fixture does not match the loaded preset")
            if not capture and live != fixture[name]: raise ValueError(f"{name}: original diverged from fixture")
            fixture[name] = live
        if candidate:
            observed = trace(exe,candidate,program)
            pins = behavior(fixture[name],observed)
            snap = pins["snapshots"]
            rows[name] = dict(
                passed=all(pins[k]["within2ms"] for k in ("strobe","gate","slide")) and
                       not any(snap[k] for k in ("pinMismatches","ledMismatches","externalRamMismatches")),
                sameStoredSong=snap["externalRamMismatches"]==0, sameLeds=snap["ledMismatches"]==0,
                comparison=pins, original=summary(fixture[name],address), candidate=summary(observed,address))
    high_rate, pin_traces = recording_pins(stimuli, exe, original, candidate, capture, golden)
    if capture:
        packed = zlib.compress(json.dumps(fixture,separators=(",",":")).encode(),9)
        capture.write_text(json.dumps(dict(schema=2,lemus=REV,originalSha1=SHA1,stimulusSha256=digest,
            traces=base64.b64encode(packed).decode(),recordingPinStimulusSha256=high_rate["stimulusSha256"],
            recordingPinRate=PIN_RATE,recordingPinTraces=pin_traces),indent=2)+"\n")
    return dict(rate=48000,scenarios=len(rows),passed=sum(r["passed"] for r in rows.values()),
                sameStoredSong=sum(r["sameStoredSong"] for r in rows.values()),
                sameLeds=sum(r["sameLeds"] for r in rows.values()), cases=rows,recordingPins384k=high_rate)


def main():
    from controller import build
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
    if args.original and hashlib.sha1(args.original.read_bytes()).hexdigest()!=SHA1: parser.error("Incorrect original controller")
    if args.candidate and args.candidate.stat().st_size!=2048: parser.error("Expected a 2048-byte controller")
    with tempfile.TemporaryDirectory() as work:
        exe = Path(work)/"board"
        build(args.lemus,exe)
        report = evaluate(exe,args.original,args.candidate,args.capture)
    if args.report:
        args.report.parent.mkdir(parents=True,exist_ok=True)
        args.report.write_text(json.dumps(report,indent=2)+"\n")
    pins = report["recordingPins384k"]
    print(f"{report['passed']}/{report['scenarios']} full TIME workflows, {report['sameStoredSong']} match all external RAM, "
          f"{report['sameLeds']} match LEDs; {pins['matchedEventValues']}/{pins['scenarios']} match 384 kHz recording pin values, "
          f"{pins['matchedEventTiming']} within 2 ms")
    return int(args.strict and (report["passed"] != report["scenarios"] or pins["matchedEventTiming"] != pins["scenarios"]))


if __name__ == "__main__": raise SystemExit(main())
