"""Render matched panel settings through the shipped WASM and the released Lemus VST3."""

import argparse
import concurrent.futures
import hashlib
import json
from pathlib import Path
import subprocess
from importlib.metadata import version
import numpy as np
from pedalboard import load_plugin
from cases import suite, with_holdouts
from lemus_state import cycles

HERE = Path(__file__).resolve().parent
PARAMETERS = {
    "lfoRate": "lfo_rate",
    "lfoWave": "lfo_waveform",
    "range": "vco_range",
    "vcoMod": "vco_mod",
    "width": "pulse_width",
    "pwm": "pwm_source",
    "pulse": "pulse_level",
    "saw": "saw_level",
    "sub": "sub_osc_level",
    "noise": "noise_level",
    "subMode": "sub_osc",
    "cutoff": "vcf_freq",
    "resonance": "vcf_res",
    "vcfEnv": "vcf_env",
    "vcfMod": "vcf_mod",
    "keyFollow": "vcf_kybd",
    "vcaMode": "vca_mode",
    "trigger": "env_trigger",
    "attack": "attack",
    "decay": "decay",
    "sustain": "sustain",
    "release": "release",
    "tune": "tune",
    "octave": "transpose",
    "porta": "portamento_mode",
    "portaTime": "portamento",
    "bendVco": "bend_vco",
    "bendVcf": "bend_vcf",
    "leverMod": "bend_lfo_mod",
    "volume": "volume",
}
CHOICES = {
    "lfoWave": ["Triangle", "Square", "Random", "Noise"],
    "range": ["16'", "8'", "4'", "2'"],
    "pwm": ["Env", "Manual", "LFO"],
    "subMode": ["1 Oct Down", "2 Oct Down", "2 Oct Down Pulse"],
    "vcaMode": ["Env", "Gate"],
    "trigger": ["Gate+Trig", "Gate", "LFO"],
    "octave": ["L", "M", "H"],
    "porta": ["Auto", "Off", "On"],
}
LINUX_SHA = "90751855d4e4d5abfc6bc68b15db5fdc3c06a3462b9812d0cc41ea2194b6c81a"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def reference(task):
    path, out, c, firmware = task
    plugin = load_plugin(str(path))
    if plugin.name != "ro-mono-101":
        raise ValueError(f"Expected ro-mono-101, got {plugin.name}")
    for k, value in c["patch"].items():
        name = PARAMETERS[k]
        param = plugin.parameters[name]
        if k in CHOICES:
            desired = CHOICES[k][value]
            setattr(plugin, name, desired)
            if param.string_value != desired:
                raise ValueError(f"{k}: expected {desired}, got {param.string_value}")
        else:
            # VERIFIED: the candidate has an exact centre at 64; the reference has a continuous 0.5 centre.
            raw = (
                (value / 128 if value <= 64 else 0.5 + (value - 64) / 126)
                if k == "tune"
                else value / 127
            )
            param.raw_value = raw
            if abs(param.raw_value - raw) > 1e-5:
                raise ValueError(f"{k} readback failed")
    plugin.parameters["sync_to_host"].raw_value = 0
    events = [(bytes(raw), frame / c["rate"]) for frame, raw in c["events"]]
    signal = plugin(
        events,
        duration=(c["length"] + 0.5) / c["rate"],
        sample_rate=c["rate"],
        num_channels=2,
        buffer_size=128,
    )
    if abs(signal.shape[1] - c["length"]) > 1 or not np.isfinite(signal).all():
        raise ValueError(c["id"])
    # Pedalboard truncates duration to frames. A half-frame guard avoids float underflow at an integer boundary.
    if signal.shape[1] < c["length"]:
        raise ValueError(f"{c['id']} was short: {signal.shape[1]} vs {c['length']}")
    cpu_cycles = cycles(plugin)
    if bool(cpu_cycles) != firmware:
        raise ValueError(
            f"Expected original firmware={firmware}, observed {cpu_cycles} CPU cycles"
        )
    np.asarray(signal[0, : c["length"]], dtype="<f4").tofile(out / (c["id"] + ".f32"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--reference-rom",
        type=Path,
        help="original 2 KiB ROM in the configured Lemus ROM folder; verify that its CPU executes",
    )
    parser.add_argument(
        "--holdouts",
        action="store_true",
        help="include 60 previously unsampled control settings and patches",
    )
    parser.add_argument(
        "--plugin", type=Path, required=True, help="ro-mono-101 0.1.7 VST3 bundle"
    )
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--jobs", type=int, default=2)
    parser.add_argument(
        "--strict",
        action="store_true",
        help="return nonzero for any mismatch or unmeasurable case",
    )
    args = parser.parse_args()
    if args.jobs < 1:
        parser.error("--jobs must be positive")
    if (
        args.reference_rom
        and hashlib.sha1(args.reference_rom.read_bytes()).hexdigest()
        != "a84bb1758582dbb800001db3663eaf3fb9d0e25d"
    ):
        parser.error("Wrong controller reference image")
    plugin = args.plugin.resolve()
    module = next(
        (
            p
            for p in plugin.rglob("*")
            if p.is_file()
            and (p.suffix in (".so", ".vst3") or p.parent.name == "MacOS")
        ),
        None,
    )
    if module is None:
        parser.error("No executable in bundle")
    sha = digest(module)
    if module.suffix == ".so" and sha != LINUX_SHA:
        parser.error("Linux binary does not match the pinned 0.1.7 x86-64 release")
    meta = plugin / "Contents/Resources/moduleinfo.json"
    if not meta.is_file() or "0.1.7" not in meta.read_text():
        parser.error("Expected 0.1.7 module metadata")
    out = args.out.resolve()
    scores = with_holdouts() if args.holdouts else suite()
    dp = out / "defuss"
    rp = out / "lemus"
    dp.mkdir(parents=True, exist_ok=True)
    rp.mkdir(exist_ok=True)
    manifest = out / "scores.json"
    manifest.write_text(json.dumps(scores, indent=2) + "\n")
    subprocess.run(["node", HERE / "render.mjs", manifest, dp], check=True)
    with concurrent.futures.ProcessPoolExecutor(args.jobs) as pool:
        list(
            pool.map(
                reference,
                ((plugin, rp, s, bool(args.reference_rom)) for s in scores),
                chunksize=2,
            )
        )
    about = dict(
        referenceController="original 80C49"
        if args.reference_rom
        else "Lemus voice keyboard",
        controllerVerifiedBy="MCS-48 totalCycles in the VST3 state after every render",
        reference="Lemus ro-mono-101 0.1.7",
        sourceCommit="650f3ca7ace2f7570725eda9ca46f98e8e4b3d1b",
        referenceBinarySha256=sha,
        model="ls101",
        wasmSha256=digest(HERE.parents[2] / "dist/ls101_engine.wasm"),
        scoresSha256=digest(manifest),
        host="Pedalboard " + version("pedalboard"),
        numpy=version("numpy"),
        scipy=version("scipy"),
        referenceBlockFrames=128,
    )
    (out / "run.json").write_text(json.dumps(about, indent=2) + "\n")
    from metrics import report

    result = report(out)
    print(json.dumps(result["counts"]))
    return int(args.strict and result["counts"].get("agree", 0) != len(scores))


if __name__ == "__main__":
    raise SystemExit(main())
