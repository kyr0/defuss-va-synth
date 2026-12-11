"""Bind the compiled firmware, board, catalog and public ABI to the measured artifacts."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess


ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = ROOT / "evidence"
MANIFEST = EVIDENCE / "la303-engine.json"
ROM = "firmware/la303.bin"
WASM = "engines/la303_engine.wasm"
REFERENCE = "295a68f5f30896d67d532f4cdf606d0aaae00189"


def load(name):
    return json.loads((EVIDENCE / name).read_text())


def verify(condition, message):
    if not condition:
        raise SystemExit(message)


def input_files():
    files = [ROOT / ROM, ROOT / WASM, ROOT / "scripts/build-la303.py",
             ROOT / "tests/la303/reference/controller-fixture.json", ROOT / "tests/la303/reference/factory-fixture.json",
             ROOT / "tests/la303/reference/time-workflows-fixture.json", ROOT / "tests/la303/reference/primary-pins-fixture.json"]
    # The measuring harness counts too: a changed tolerance or stimulus is a changed qualification.
    for folder in ("native/la303/firmware", "native/la303/romtools", "native/la303/engine", "vendor/lemus-tb303", "src/la303",
                   "tests/la303/reference", "tests/la303/hardware"):
        files.extend(p for p in (ROOT / folder).rglob("*")
                     if p.suffix in {".c", ".cpp", ".h", ".py", ".ts", ".mjs"} and "__pycache__" not in p.parts)
    return sorted(files)


def counts(value):
    """The integer results of a comparison (cases, events, frames). Floats vary with the host's math library, and so
    does bit-identity against a natively compiled reference, so neither decides a re-qualification."""
    if isinstance(value, dict):
        return {k: counts(v) for k, v in value.items() if k != "bitIdentical" and counts(v) is not None}
    if isinstance(value, list):
        return [counts(v) for v in value]
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def qualify():
    hashes = {p.relative_to(ROOT).as_posix(): sha256(p.read_bytes()).hexdigest() for p in input_files()}
    board = load("la303-controller.json")
    audio = load("la303-audio.json")
    hardware = load("la303-hardware.json")
    verify(board["candidateSha256"] == hashes[ROM], "Re-run the controller comparison on firmware/la303.bin")
    verify(audio["wasmSha256"] == hashes[WASM], "Re-run the audio comparison on the current WASM")
    verify(hardware["wasmSha256"] == hashes[WASM] and hardware["dinSync"]["nNotes"] == 400
           and len(hardware["acidvoice"]["takes"]) == 3, "Re-run both physical recording comparisons on the current WASM")
    verify(board["lemus"] == audio["lemus"] == REFERENCE, "Native reference revision changed")
    catalog = json.loads(subprocess.check_output(["node", ROOT / "tests/la303/reference/factory.mjs", "catalog", ROOT / "src/la303"]))
    verify(audio["factoryBankSha256"] == sha256(json.dumps(catalog, sort_keys=True).encode()).hexdigest(),
           "The factory presets changed: re-run make la303-audio")
    verify(len((ROOT / ROM).read_bytes()) == 2048 and (ROOT / ROM).read_bytes() in (ROOT / WASM).read_bytes(),
           "Rebuild the WASM with the released libre firmware")
    verify(board["totals"]["scenarios"] == len(board["scenarios"]) >= 202 and board["totals"]["snapshots"] >= 845,
           "Controller reference cases or battery snapshots missing")
    verify(board["highRate"]["scenarios"] == 10 and board["highRate"]["rate"] == 384000,
           "Re-run the 384 kHz physical pin comparisons")
    verify(board["timeWorkflows"]["scenarios"] == 8,
           "Re-run the TIME review and real-time entry comparison")
    recording = board["timeWorkflows"]["recordingPins384k"]
    verify(recording["rate"] == 384000 and recording["scenarios"] == 5
           and recording["candidateSha256"] == hashes[ROM],
           "Re-run the five 384 kHz live recording comparisons on the released ROM")
    controls = load("la303-oracle-controls.json")
    verify(controls["fixtureSha256"] == hashes["tests/la303/reference/controller-fixture.json"]
           and controls["positive"]["strictPass"] == board["totals"]["scenarios"]
           and controls["negative"]["strictPass"] == 0, "Controller fixture control runs are stale: make la303-evidence")
    primary = board["primaryPins384k"]
    verify(primary["scenarios"] == board["totals"]["scenarios"] and primary["rate"] == 384000
           and primary["candidateSha256"] == hashes[ROM]
           and primary["originalSha256"] == controls["positive"]["programSha256"]
           and controls["primaryPinsFixtureSha256"] == hashes["tests/la303/reference/primary-pins-fixture.json"]
           and controls["positive"]["primaryPins384kTimingMatches"] == primary["scenarios"]
           and controls["negative"]["primaryPins384kActiveValueMatches"] == 0,
           "Repeat the full high-rate panel and clock comparisons on the current controller")
    verify(controls["timeFixtureSha256"] == hashes["tests/la303/reference/time-workflows-fixture.json"]
           and controls["positive"]["timeWorkflowPass"] == board["timeWorkflows"]["scenarios"]
           and controls["negative"]["timeWorkflowPass"] == 0
           and controls["positive"]["recording384kTimingMatches"] == recording["scenarios"]
           and controls["negative"]["recording384kValueMatches"] == 0,
           "Repeat the original-ROM and blank-ROM TIME controls against the current traces")
    direct, original = audio["directMidi"], audio["originalPositiveControl"]
    verify(direct["passed"] == direct["bitIdentical"] == direct["total"] >= 108, "Native/WASM voice parity regressed")
    verify(original["passedPcm"] == original["pinTimingMatches"] == original["total"] == 24,
           "The original ROM must reproduce all 24 factory arrangements on the released WASM")
    verify(audio["embeddedSequencer"]["total"] == 24, "Missing libre sequencer comparisons")
    cycles = load("la303-preset-cycles.json")
    # The control runs and the two-cycle comparison need the private original ROM: a new ROM or WASM fails here until
    # make la303-evidence re-measures them (tests/la303/reference/oracle_controls.py, preset_cycles.py).
    verify(cycles["libreRomSha256"] == hashes[ROM] and cycles["engineSha256"] == hashes[WASM]
           and cycles["originalRomSha256"] == controls["positive"]["programSha256"]
           and cycles["loopsPerPreset"] == 2 and cycles["factoryPresets"] == len(cycles["perPreset"]) == 24,
           "Re-run the two-cycle factory comparison on the current firmware and engine: make la303-evidence")
    high = audio["nativeFactoryPins384k"]
    verify(high["candidateSha256"] == hashes[ROM] and high["rate"] == 384000 and high["total"] == 24,
           "Re-run the high-rate factory arrangement comparison on the current libre ROM")
    return {"schema": 1, "baseCommit": "2a41e3535977ad2ec51770e8f12b09f1f5369c98",
            "lemusCommit": REFERENCE, "compiler": "Zig 0.14.1 (Clang/LLD), wasm32-wasi reactor",
            "firmwareLicense": "GPL-3.0-only", "engineLicense": "AGPL-3.0-only", "sha256": hashes}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--record", type=Path, metavar="AUDIO_REPORT",
                        help="record the hashes; needs a fresh make la303-audio report whose results equal the evidence")
    args = parser.parse_args()
    result = qualify()
    if args.record:
        fresh, released = json.loads(args.record.read_text()), load("la303-audio.json")
        for key in ("directMidi", "embeddedSequencer", "nativeFactoryPins384k", "factoryBankSha256", "directStimulusSha256"):
            verify(counts(fresh[key]) == counts(released[key]),
                   f"{key} differs from evidence/la303-audio.json: re-measure and update the evidence before recording")
        MANIFEST.write_text(json.dumps(result, indent=2) + "\n")
    else:
        verify(result == load(MANIFEST.name), "LA-303 sources or artifacts changed since qualification")
    board = load("la303-controller.json")["totals"]
    factory = load("la303-audio.json")["embeddedSequencer"]
    print(f"LA-303 release hashes verified. Libre controller: {board['pass']}/{board['scenarios']} strict cases; "
          f"libre factory PCM: {factory['passedPcm']}/{factory['total']} within the waveform threshold.")
