"""Measure the rendered PCM. Tolerances are engineering targets for this comparison."""

import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import numpy as np
from scipy import ndimage, signal
from scipy.io import wavfile


def db(x):
    return 20 * np.log10(np.maximum(np.abs(x), 1e-12))


def rms(x):
    return np.sqrt(np.mean(np.asarray(x, dtype=float) ** 2))


def spectrum(x, sr):
    n = len(x)
    fft = 1 << (max(1024, 2 * n) - 1).bit_length()
    return np.fft.rfftfreq(fft, 1 / sr), np.abs(
        np.fft.rfft(x * np.hanning(n), fft)
    ) / max(n / 4, 1)


def peak(f, a, lo, hi):
    i0 = max(1, int(np.searchsorted(f, lo)))
    i1 = min(len(f) - 1, int(np.searchsorted(f, hi)))
    if i1 <= i0:
        raise ValueError("empty frequency search")
    k = i0 + np.argmax(a[i0:i1])
    v = np.log(np.maximum(a[k - 1 : k + 2], 1e-18))
    den = v[0] - 2 * v[1] + v[2]
    off = (
        float(np.clip(0.5 * (v[0] - v[2]) / den, -0.5, 0.5)) if abs(den) > 1e-12 else 0
    )
    return (k + off) * (f[1] - f[0]), np.exp(v[1] - 0.25 * (v[0] - v[2]) * off)


def partials(x, sr, hz, indices):
    f, a = spectrum(x, sr)
    width = min(hz * 0.3, max(4.0, hz * 0.025))
    return np.array([peak(f, a, hz * k - width, hz * k + width)[1] for k in indices])


def crossing_track(x, sr, hz=400):
    y = x - np.median(x)
    idx = np.flatnonzero((y[:-1] < 0) & (y[1:] >= 0))
    if len(idx) < 5:
        raise ValueError("insufficient cycles")
    t = (idx - y[idx] / (y[idx + 1] - y[idx])) / sr
    dt = np.diff(t)
    keep = (dt > 1 / 21000) & (dt < 1 / 12)
    if sum(keep) < 3:
        raise ValueError("no usable cycle intervals")
    grid = np.arange((t[0] + t[1]) / 2, (t[-1] + t[-2]) / 2, 1 / hz)
    return grid, np.interp(grid, ((t[1:] + t[:-1]) / 2)[keep], 1 / dt[keep])


def cross(values, times, value, rising=True, start=0):
    idx = np.flatnonzero(
        (times >= start) & ((values >= value) if rising else (values <= value))
    )
    if not len(idx):
        raise ValueError("threshold not reached in recorded interval")
    i = idx[0]
    if i == 0 or values[i] == values[i - 1]:
        return times[i]
    return (
        np.interp(value, [values[i - 1], values[i]], [times[i - 1], times[i]])
        if rising
        else np.interp(value, [values[i], values[i - 1]], [times[i], times[i - 1]])
    )


def env_feature(y, c):
    sr = c["rate"]
    m = c["metric"]
    off = c["off"] / sr
    times = np.arange(len(y)) / sr
    # Two periods at A5 suppress oscillator ripple without obscuring slider-scale changes.
    env = np.sqrt(
        np.maximum(
            0, ndimage.uniform_filter1d(y.astype(float) ** 2, round(sr * 2 / 880))
        )
    )
    held = (times > 0.095) & (times < off)
    top = float(env[held].max())
    if top < 1e-6:
        raise ValueError("no envelope peak")
    if m == "sustain":
        return float(np.median(env[(times > off - 0.15) & (times < off - 0.02)]))
    if m == "attack":
        start = cross(env, times, 0.1 * top, start=0.09)
        return 1000 * (cross(env, times, 0.9 * top, start=start) - start)
    tpeak = times[np.flatnonzero(held)[0] + int(np.argmax(env[held]))]
    start = tpeak if m == "decay" else off - 0.001
    if m == "release":
        top = float(np.median(env[(times > off - 0.12) & (times < off - 0.01)]))
    t0 = cross(env, times, 0.90 * top, False, start)
    return 1000 * (cross(env, times, 0.90 * top / np.e, False, t0) - t0)


def mel_grid(x, sr):
    _, _, s = signal.stft(
        x, sr, window="hann", nperseg=2048, noverlap=1536, boundary=None, padded=False
    )
    fs = np.fft.rfftfreq(2048, 1 / sr)
    edges = 28 * np.power(2, np.arange(30) / 3)
    bands = [
        np.sum(abs(s[(fs >= lo) & (fs < hi)]) ** 2, axis=0)
        for lo, hi in zip(edges, edges[1:])
        if np.any((fs >= lo) & (fs < hi))
    ]
    energy = np.array(bands)
    return np.maximum(
        -70, 10 * np.log10(np.maximum(energy, 1e-15) / max(energy.max(), 1e-15))
    )


def percentiles(x):
    return np.diff(np.percentile(x, [5, 95]))[0]


def get_features(c, y, base):
    sr = c["rate"]
    m = c["metric"]
    off = c["off"] / sr
    steady = y[int((off - min(0.55, (off - 0.1) * 0.65)) * sr) : int((off - 0.03) * sr)]
    expected = 440 * 2 ** ((c["note"] - 69 + c.get("shift", 0)) / 12) / c.get("div", 1)
    f, a = spectrum(steady, sr)
    if m in ("pitch", "oscillator"):
        if rms(steady) < 1e-5:
            raise ValueError("pitched source is silent")
        freq = peak(f, a, 25, min(13000, sr / 2 - 100))[0]
        if m == "pitch":
            return {"pitch_Hz": freq}
        ids = (
            [1, 3, 5, 7, 9, 11]
            if c["wave"] in ("square", "sub1", "sub2")
            else (
                [1, 2, 3, 5, 6, 7, 9, 10, 11]
                if c["wave"] == "subpulse"
                else list(range(1, 13))
            )
        )
        h = partials(steady, sr, freq, ids)
        return {"pitch_Hz": freq, "harmonics_dB": np.maximum(db(h / h[0]), -65)}
    if m == "spectrum":
        h = partials(steady, sr, expected, range(1, 9))
        return {"harmonics_dB": np.maximum(db(h / max(1e-12, h[0])), -65)}
    if m == "level":
        return {"level_dBr": db(rms(steady) / base["level"])}
    if m == "duty":
        if db(rms(steady) / base["level"]) < -55:
            return {"duty_percent": 0.0}
        h = partials(steady, sr, expected, [1, 2])
        return {"duty_percent": 100 / np.pi * np.arccos(np.clip(h[1] / h[0], 0, 1))}
    if m == "colour":
        ff, psd = signal.welch(steady, fs=sr, nperseg=2048, noverlap=1024)
        centers = np.array([250, 500, 1000, 2000, 4000, 8000])
        bands = [
            np.mean(psd[(ff >= v / np.sqrt(2)) & (ff < v * np.sqrt(2))])
            for v in centers
        ]
        return {
            "slope_dB_per_oct": np.polyfit(np.log2(centers), 10 * np.log10(bands), 1)[0]
        }
    if m in ("resonant_pitch", "env_depth", "oscillates"):
        relative = db(rms(steady) / base["reslevel"])
        if m == "oscillates":
            return {"sustained": int(relative >= -36), "relative_rms_dB": relative}
        if relative < -55:
            raise ValueError("resonant output below detection floor")
        freq = peak(f, a, 8, min(22000, sr * 0.48))[0]
        if m == "env_depth":
            return {"sweep_octaves": np.log2(freq / base["env_hz"])}
        return {"selfosc_Hz": freq}
    if m in ("attack", "release", "decay", "sustain"):
        val = env_feature(y, c)
        return (
            {"sustain_percent": 100 * val / base["sustain"]}
            if m == "sustain"
            else {"time_ms": val}
        )
    if m in ("lfo_rate", "mod_depth", "cutoff_span"):
        section = y[int(sr * 0.35) : int((off - 0.05) * sr)]
        tm, freq = crossing_track(section, sr)
        cents = 1200 * np.log2(np.maximum(freq, 1.0))
        span = percentiles(cents)
        if m != "lfo_rate":
            return {"span_cents": span}
        if span < 2:
            raise ValueError("pitch modulation below 2 cents")
        ff, sp = spectrum(cents - np.mean(cents), 400)
        return {"lfo_Hz": peak(ff, sp, max(0.095, 0.6 / tm[-1]), 70)[0]}
    if m == "pwm_span":
        width = round(0.018 * sr)
        t = np.arange(width) / sr
        kernels = np.exp(
            -2j * np.pi * np.array([expected, 2 * expected])[:, None] * t
        ) * np.hanning(width)
        duties = []
        for i in range(round(0.13 * sr), c["off"] - width, round(0.01 * sr)):
            h = np.abs(kernels @ y[i : i + width])
            if h[0] > 1e-5:
                duties.append(100 / np.pi * np.arccos(np.clip(h[1] / h[0], 0, 1)))
        if not duties:
            raise ValueError("pulse source below floor")
        return {"duty_span_pp": percentiles(duties)}
    if m == "glide":
        tm, hz = crossing_track(y[int(0.3 * sr) : int(3.84 * sr)], sr, hz=1000)
        tm = tm + 0.3
        cents = 1200 * np.log2(hz / 440)
        begin = cross(cents, tm, 120, start=0.64)
        end = cross(cents, tm, 1200 * (1 - 0.9 / np.e), start=begin)
        return {"time_ms": 1000 * (end - begin)}
    if m == "priority":
        frames = [
            y[int((t - 0.05) * sr) : int((t + 0.05) * sr)]
            for t in [0.20, 0.40, 0.60, 0.80, 1.05]
        ]
        freq = [peak(*spectrum(block, sr), 150, 1500)[0] for block in frames]
        return {"notes": np.rint(69 + 12 * np.log2(np.array(freq) / 440)).astype(int)}
    if m == "patch":
        return {"time_band_dB": mel_grid(y, sr)}
    raise ValueError(m)


def scalar_row(k, u, v, tol, unit, log_pitch=False):
    error = float(abs(1200 * np.log2(u / v))) if log_pitch else float(abs(u - v))
    return dict(
        feature=k,
        dut=round(float(u), 5),
        reference=round(float(v), 5),
        error=round(error, 5),
        tolerance=round(float(tol), 5),
        errorUnit=unit,
        agree=bool(error <= tol),
    )


def evaluate(m, d, r):
    checks = []
    for k, u in d.items():
        v = r[k]
        if k == "relative_rms_dB":
            continue
        if k in ("harmonics_dB", "time_band_dB"):
            keep = (
                (np.maximum(u, v) > -50)
                if k == "time_band_dB"
                else np.ones_like(u, dtype=bool)
            )
            delta = np.sqrt(np.mean((u[keep] - v[keep]) ** 2))
            tol = 4 if k == "time_band_dB" else (3 if m == "spectrum" else 2)
            result = dict(
                feature=k,
                error=round(float(delta), 4),
                tolerance=tol,
                errorUnit="dB RMS",
                agree=bool(delta <= tol),
            )
            if k == "harmonics_dB":
                result.update(
                    dut=np.round(u, 2).tolist(), reference=np.round(v, 2).tolist()
                )
            checks.append(result)
        elif k == "notes":
            err = int(np.sum(u != v))
            checks.append(
                dict(
                    feature=k,
                    dut=u.tolist(),
                    reference=v.tolist(),
                    error=err,
                    tolerance=0,
                    errorUnit="different notes",
                    agree=(err == 0),
                )
            )
        else:
            if k == "pitch_Hz":
                tol, unit = 10, "cent"
            elif k == "selfosc_Hz":
                tol, unit = 100, "cent"
            elif k == "time_ms":
                tol, unit = max(8.0, abs(v) * 0.20), "ms"
            elif k == "lfo_Hz":
                tol, unit = max(0.05, abs(v) * 0.10), "Hz"
            elif k == "span_cents":
                tol, unit = max(45, abs(v) * 0.15), "cent"
            elif k in ("duty_percent", "duty_span_pp"):
                tol, unit = 4, "percentage points"
            elif k == "sustain_percent":
                tol, unit = 5, "percentage points"
            elif k == "level_dBr":
                tol, unit = 2, "dB"
            elif k == "slope_dB_per_oct":
                tol, unit = 1.5, "dB/octave"
            elif k == "sweep_octaves":
                tol, unit = 0.35, "octave"
            elif k == "sustained":
                tol, unit = 0, "state difference"
            else:
                raise ValueError(k)
            checks.append(
                scalar_row(k, u, v, tol, unit, k in ("pitch_Hz", "selfosc_Hz"))
            )
    return checks


def report(out):
    scores = json.loads((out / "scores.json").read_text())
    byname = {s["id"]: s for s in scores}

    def audio(engine, c):
        y = np.fromfile(out / engine / (c["id"] + ".f32"), dtype="<f4")
        if len(y) != c["length"] or not np.isfinite(y).all():
            raise ValueError("Invalid PCM: " + c["id"])
        return y

    bases = {}
    for e in ("defuss", "lemus"):

        def mid(name):
            c = byname[name]
            return audio(e, c)[
                c["off"] - round(0.55 * c["rate"]) : c["off"] - round(0.03 * c["rate"])
            ]

        s = byname["vcf-env-0"]
        y = mid(s["id"])
        hz = peak(*spectrum(y, s["rate"]), 8, 20000)[0]
        basesc = dict(
            level=rms(mid("mix-saw-127")),
            reslevel=rms(mid("resonance-onset-127")),
            env_hz=hz,
            sustain=env_feature(
                audio(e, byname["env-sustain-127"]), byname["env-sustain-127"]
            ),
        )
        if min(basesc.values()) <= 0:
            raise ValueError("Invalid normalization for " + e)
        bases[e] = basesc
    rows = []
    for c in scores:
        details = {}
        for e in bases:
            try:
                details[e] = get_features(c, audio(e, c), bases[e])
            except ValueError as exc:
                details[e] = str(exc)
        if any(isinstance(v, str) for v in details.values()):
            rows.append(
                dict(
                    id=c["id"],
                    group=c["group"],
                    status="unmeasurable",
                    reason={e: v for e, v in details.items() if isinstance(v, str)},
                )
            )
            continue
        checks = evaluate(c["metric"], details["defuss"], details["lemus"])
        row = dict(
            id=c["id"],
            group=c["group"],
            status="agree" if all(x["agree"] for x in checks) else "different",
            checks=checks,
        )
        if c["metric"] == "oscillates":
            row["rms_dBr"] = {
                e: round(v["relative_rms_dB"], 3) for e, v in details.items()
            }
        rows.append(row)
    groups = defaultdict(Counter)
    for row in rows:
        groups[row["group"]][row["status"]] += 1
    data = dict(
        schema=1,
        **json.loads((out / "run.json").read_text()),
        counts=dict(Counter(r["status"] for r in rows)),
        groups=groups,
        normalization=bases,
        rows=rows,
    )
    (out / "results.json").write_text(
        json.dumps(data, indent=2, allow_nan=False) + "\n"
    )
    return data


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("out", type=Path)
    print(json.dumps(report(p.parse_args().out)["counts"]))
