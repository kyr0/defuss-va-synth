"""Cross-check factory arrangements through the shipped TS Device, CPU pins and analog circuit."""
import hashlib
import json
import math
from pathlib import Path
import subprocess
import statistics

from controller import edge_comparison, trace
from scenarios import pattern
from source import HERE, REV, SHA1

FIXTURE = HERE / "factory-fixture.json"
RATE = 48000


def catalog(path):
    return json.loads(subprocess.check_output(["node", HERE/"factory.mjs", "catalog", path]))


def specification(presets):
    rows = []
    for index, preset in enumerate(presets):
        times = {"note": 0, "tie": 1, "rest": 2}
        notes = [
            (step["key"], sum(1 << i for i, modifier in enumerate(("down", "up", "accent", "slide"))
                              if step.get(modifier)), times[step.get("time", "note")])
            for step in preset["steps"]
        ]
        # Include the following downbeat. Stop early enough to hear the analog release.
        triplet = preset.get("triplet", False)
        frames = round(RATE * (len(notes) + 1) * 60 / preset["bpm"] / (3 if triplet else 4))
        rows.append(dict(id=f"sequence-{index:02}", index=index, name=preset["name"], genre=preset["genre"],
                         rate=RATE, pre=9600, playing=frames, tail=7200,
                         program=[pattern(0, 0, 0, notes, triplet), f"bpm {preset['bpm']}", "capture 1",
                                  "reset", "ticks 9600", "run 1", f"ticks {frames}", "run 0", "ticks 7200"]))
    return rows


def capture(scores, exe, image, rate):
    if rate % RATE: raise ValueError("High-rate replay requires integral clock scaling")
    pins = {}
    for score in scores:
        program = [f"ticks {int(line.split()[1]) * (rate // RATE)}" if line.startswith("ticks ") else line
                   for line in score["program"]]
        bus = trace(exe, image, program, rate)
        pins[score["id"]] = {k:bus[k] for k in ("strobe", "gate", "slide")}
    return pins


def get_reference(scores, exe, original, capture_to):
    stimulus = hashlib.sha256(json.dumps(scores, sort_keys=True).encode()).hexdigest()
    live = {k:capture(scores, exe, original, rate) for k,rate in (("traces", RATE), ("traces384k", 384000))} if original else None
    if capture_to:
        capture_to.write_text(json.dumps(dict(schema=2, lemus=REV, originalSha1=SHA1,
            stimulusSha256=stimulus, description="Physical pin events only. traces: 48 kHz frames. traces384k: 384 kHz frames.",
            **live), separators=(",", ":"))+"\n")
        return live["traces"], live["traces384k"]
    fixture = json.loads(FIXTURE.read_text())
    if fixture["stimulusSha256"] != stimulus:
        raise ValueError("Factory controller fixture requires capture against the updated arrangements")
    for key in ("traces", "traces384k"):
        if live is not None and live[key] != fixture[key]:
            raise ValueError(f"Pinned native board and original disagree with captured {key}")
    return fixture["traces"], fixture["traces384k"]


def native_performance(pots, pins, frames):
    # board.cpp stamps the elapsed-frame count after tick. A latch transition within tick N
    # affects the voice at zero-based frame N-1. Several lines can change within one tick.
    events = [[0, i, v] for i, v in enumerate(pots)]
    edges = {}
    for kind, sequence in pins.items():
        for frame, *value in sequence:
            edges.setdefault(frame-1, {})[kind] = value
    note, gate, accent, slide = 36, 0, 0, 0
    pos = 0
    for frame, change in sorted(edges.items()):
        if frame > pos:
            events.append([7, frame-pos, 0])
        if "strobe" in change:
            dac, accent = change["strobe"]
            note = dac + 13
        if "gate" in change:
            gate = change["gate"][0]
        if "slide" in change:
            slide = change["slide"][0]
        flags = gate | accent << 1 | slide << 2 | int("strobe" in change) << 3
        events.append([6, note, flags])
        pos = frame
    if pos < frames:
        events.append([7, frames-pos, 0])
    return events


def render_application(scores, source, wasm, directory, workspace, image=None):
    workspace.mkdir()
    manifest = directory/"performances.json"
    manifest.write_text(json.dumps(scores))
    subprocess.run(["node", HERE/"factory.mjs", "play", source, wasm, manifest, workspace,
                    *([image] if image else [])], check=True)


def compare_performances(scores, pins, observer, rate):
    rows = []
    kinds = ("strobe", "gate", "slide")
    offsets = {kind: [] for kind in kinds}
    gate_deltas = {0: [], 1: []}
    for score in scores:
        key = score["id"]
        observed = observer(key)
        comparison = edge_comparison(pins[key], observed, tolerance=rate//500)
        for kind in kinds:
            if comparison[kind]["values"]:
                offsets[kind].extend(abs(g[0]-v[0]) for g,v in zip(pins[key][kind], observed[kind]))
                if kind == "gate":
                    for g,v in zip(pins[key][kind], observed[kind]):
                        gate_deltas[g[1]].append(v[0]-g[0])
        rows.append(dict(id=key, name=score["name"], genre=score["genre"], pins=comparison,
                         pinValuesMatch=all(r["values"] for r in comparison.values()),
                         pinTimingMatches=all(r["within2ms"] for r in comparison.values())))
    by_pin = {}
    for kind in kinds:
        streams = [r["pins"][kind] for r in rows]
        errors = sorted(offsets[kind])
        by_pin[kind] = dict(referenceEvents=sum(x["reference"] for x in streams),
                            candidateEvents=sum(x["candidate"] for x in streams),
                            valueMatchedCases=sum(x["values"] for x in streams),
                            timingMatchedCases=sum(x["within2ms"] for x in streams),
                            comparedEventsInValueMatchedCases=len(errors),
                            absoluteDeltaFrames=dict(median=statistics.median(errors),
                                p95=errors[math.ceil(.95*len(errors))-1], maximum=errors[-1]) if errors else None)
    for level, label in ((0, "falling"), (1, "rising")):
        values = gate_deltas[level]
        by_pin["gate"][label] = dict(events=len(values), earlyBeyond2ms=sum(x < -rate//500 for x in values),
            lateBeyond2ms=sum(x > rate//500 for x in values), signedDeltaFrames=dict(
                minimum=min(values),median=statistics.median(values),maximum=max(values)) if values else None)
    return dict(byPin=by_pin, pinValuesMatch=sum(r["pinValuesMatch"] for r in rows),
                pinTimingMatches=sum(r["pinTimingMatches"] for r in rows),total=len(rows),cases=rows)


def results(scores, pins, native, candidate, measure):
    report = compare_performances(scores, pins, lambda key:json.loads((candidate/(key+".json")).read_text()), RATE)
    for row in report["cases"]:
        key = row["id"]
        row.update(measure(native/(key+".f32"), candidate/(key+".f32"), RATE))
    report["shapeError"] = {}
    for key in ("envelopeErrorPercent", "stftMagnitudeErrorPercent", "meanSpectrumErrorPercent"):
        values = [r[key] for r in report["cases"]]
        report["shapeError"][key] = dict(min=min(values), median=statistics.median(values), max=max(values))
    report["passedPcm"] = sum(r["passed"] for r in report["cases"])
    report["frames"] = sum(r["frames"] for r in report["cases"])
    return report


def resampled_slide_counts(traces):
    # Fixed high-rate events, sampled at each of the 8 possible 48 kHz offsets. A
    # low-high pair falling between two samples produces no observed transition.
    counts = [0]*8
    for bus in traces.values():
        for phase in range(8):
            sample = {}
            for time, level in bus["slide"]:
                sample[(time-phase+7)//8] = level
            previous = 0
            for level in sample.values():
                counts[phase] += level != previous
                previous = level
    return counts


def native_diagnostic(scores, reference, board, candidate):
    observed = capture(scores, board, candidate, 384000)
    report = compare_performances(scores, reference, lambda key:observed[key], 384000)
    report.update(rate=384000, candidateSha256=hashlib.sha256(candidate.read_bytes()).hexdigest(),
                  slideCountsAfterSamplingAt48k=dict(reference=resampled_slide_counts(reference),
                                                     candidate=resampled_slide_counts(observed)))
    return report
