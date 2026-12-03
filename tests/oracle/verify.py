"""Render and validate a native board using supplied firmware in a private work directory."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

import numpy as np


MODELS = {"jp8000": (88200, 573300), "virus-b": (46875, 304688)}
SCORES = Path(__file__).parent.resolve()


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read_pcm(path, frames):
    data = np.fromfile(path, dtype="<f4")
    if len(data) != frames * 2 or not np.isfinite(data).all():
        raise ValueError(f"{path.name} has an unexpected length or non-finite samples")
    return data.reshape(-1, 2).astype(np.float64)


def delta_metrics(reference, other, threshold):
    diff = np.abs(reference - other)
    frames = np.flatnonzero(np.max(diff, axis=1) > threshold)
    return {
        "first_frame_above_threshold": int(frames[0]) if len(frames) else None,
        "max_abs": float(diff.max()),
        "rms": float(np.sqrt(np.mean(diff ** 2))),
    }


def spectral_peak(pcm, rate, start):
    # Use the left channel with a Hann window on the sustained part of each note.
    window = pcm[round(start * rate):round((start + 0.45) * rate), 0]
    size = 4 * (1 << (len(window) - 1).bit_length())
    spectrum = np.abs(np.fft.rfft(window * np.hanning(len(window)), n=size))
    frequency = np.fft.rfftfreq(size, 1 / rate)
    band = (frequency >= 55) & (frequency <= 1500)
    return float(frequency[band][np.argmax(spectrum[band])])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", choices=MODELS)
    parser.add_argument("binary", type=Path)
    parser.add_argument("firmware", type=Path)
    parser.add_argument("work", type=Path, help="empty or previous run directory for just this model/board")
    parser.add_argument("--json", type=Path, help="write shareable numerical results")
    parser.add_argument("--candidate", type=Path, help="compare this raw, native-rate stereo float32LE capture")
    parser.add_argument("--require-exact", action="store_true", help="require candidate byte equality")
    args = parser.parse_args()
    if args.require_exact and args.candidate is None:
        parser.error("--require-exact requires --candidate")
    rate, frames = MODELS[args.model]
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    traces = {
        "score": args.model, "repeat": args.model, "mute": "silence",
        "held": args.model + "-held", "cutoff": args.model + "-cutoff",
    }
    captures = {}
    for render, name in traces.items():
        path = work / (render + ".f32le")
        with (work / (render + ".log")).open("wb") as log:
            subprocess.run([args.binary.resolve(), args.firmware.resolve(), SCORES / (name + ".tsv"),
                            str(frames), path], cwd=work, stdout=log, stderr=subprocess.STDOUT,
                           check=True, timeout=600)
        captures[render] = read_pcm(path, frames)

    baseline = captures["score"]
    mute = captures["mute"]
    score_file = work / "score.f32le"
    control_threshold = 1e-4
    controls = {name: delta_metrics(baseline, captures[name], control_threshold)
                for name in ("mute", "held", "cutoff")}
    pitch = [spectral_peak(baseline - mute, rate, start) for start in (3.12, 4.62)]
    peak = float(np.abs(baseline).max())
    mute_peak = float(np.abs(mute).max())
    # Each control is a separate boot with just one MIDI edit. Check that the
    # first significant difference follows the corresponding edit strictly or exactly.
    times = np.loadtxt(SCORES / (args.model + ".tsv"), dtype=int)[:, 0]
    cutoff_at = int(np.loadtxt(SCORES / (args.model + "-cutoff.tsv"), dtype=int)[1, 0])
    checks = {
        "repeat_byte_exact": digest(score_file) == digest(work / "repeat.f32le"),
        "peak_exceeds_blank_score_20dB": peak > 10 * mute_peak and peak > 0.01,
        "octave_ratio": 1.8 < pitch[1] / max(pitch[0], 1) < 2.2,
    }
    for condition, when in (("mute", times[0]), ("held", times[-1]), ("cutoff", cutoff_at)):
        first = controls[condition]["first_frame_above_threshold"]
        checks[condition + "_causally_changes_pcm"] = first is not None and first >= when
    results = {
        "model": args.model, "rate_hz": rate, "frames": frames,
        "format": "stereo interleaved float32 little-endian",
        "firmware_sha256": digest(args.firmware), "score_tsv_sha256": digest(SCORES / (args.model + ".tsv")),
        "pcm_sha256": digest(score_file), "score_peak": peak, "blank_score_peak": mute_peak,
        "dominant_hz_by_note": pitch, "control_threshold_full_scale": control_threshold,
        "control_differences": controls,
    }
    if args.candidate:
        candidate = read_pcm(args.candidate, frames)
        same = digest(score_file) == digest(args.candidate)
        results["candidate"] = {
            "pcm_sha256": digest(args.candidate), "byte_exact": same,
            **delta_metrics(baseline, candidate, 0),
        }
        if args.require_exact:
            checks["candidate_byte_exact"] = same
    results["checks"] = {name: bool(value) for name, value in checks.items()}
    encoded = json.dumps(results, indent=2) + "\n"
    if args.json:
        args.json.write_text(encoded)
    print(encoded, end="")
    return 0 if all(checks.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
