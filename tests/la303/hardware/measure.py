#!/usr/bin/env python3
"""Measure the release WASM against two publishers' recordings of the original instrument."""

# SPDX-License-Identifier: GPL-3.0-only
import argparse
import concurrent.futures
import hashlib
import io
import json
import subprocess
import tempfile
import wave
import zipfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RATE = 44100
SWEEPS = ('cutoff', 'resonance', 'envmod', 'decay', 'accent')
DIN_URL = 'https://privat.bahnhof.se/wb447909/dinsync/files/x0x-reference.zip'
ACID = {
    '303_60': (60, 100, '63049eec8a166f7d098b649bb2777b341c15c84779c30f27247684161bcb284b'),
    '303_0_0': (0, 0, '6677fbf03f12f4ac946657d1e51b84352eb99057a03f26a4ce626d937352d05a'),
    '303_100': (100, 100, '18ca2f17b431a7ee56b484effed1004981c424802af08340db954680d06aca45'),
}


def sha256(path):
    with path.open('rb') as binary:
        return hashlib.file_digest(binary, 'sha256').hexdigest()


def verified(cache, filename, url, expected, fetch):
    path = cache / filename
    if fetch and not path.exists():
        with tempfile.NamedTemporaryFile(dir=cache, delete=False) as tmp:
            temporary = Path(tmp.name)
        try:
            subprocess.run(
                ['curl', '--fail', '--location', '--retry', '2', '--output', temporary, url],
                check=True,
            )
            if sha256(temporary) != expected:
                raise ValueError(f'Source hash changed: {url}')
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)
    if not path.is_file() or sha256(path) != expected:
        raise ValueError(f'Provide {filename} with SHA-256 {expected} in {cache}, or use --fetch')
    return path


def cc(percent):
    return int(np.floor(percent * 127 / 100 + 0.5))


def scores():
    """One stock instrument per recording. MIDI note 36 is low C (65.41 Hz)."""
    result = {}
    for group, base in zip('ABCDE', (0, 25, 50, 75, 100)):
        for k, knob in enumerate(SWEEPS):
            name = f'{group}{k + 1}'
            notes = []
            for i in range(16):
                values = [base] * 5
                values[k] = (1 + i // 4) * 25
                square = (i // 2) % 2
                accent = i % 2
                notes.append(
                    {
                        'id': f'{name}-{i + 1:02}',
                        'sweep': knob,
                        'percents': values,
                        'pitch': 36,
                        'velocity': 127 if accent else 80,
                        'controls': [64, *map(cc, values), 76, square],
                        'wait': 1.14 if i == 0 else 1.675,
                        'gate': 1.325,
                    }
                )
            result[name] = notes
    for name, (cutoff, resonance, _) in ACID.items():
        # The source labels cutoff, resonance and accent.
        # Its steady, unaccented first note is B-flat 2 as measured in the original MP3s.
        result[name] = [
            {
                'id': name,
                'pitch': 46,
                'velocity': 80,
                'wait': 0.25,
                'gate': 0.09,
                'controls': [64, cc(cutoff), cc(resonance), 0, cc(65), 127, 76, 0],
            }
        ]
    return result


def render(specs, wasm, directory, jobs):
    def run(item):
        name, notes = item
        score = directory / (name + '.json')
        score.write_text(json.dumps(notes))
        subprocess.run(['node', HERE / 'render.mjs', wasm, score, directory], check=True)

    with concurrent.futures.ThreadPoolExecutor(jobs) as pool:
        list(pool.map(run, specs.items()))


def db(amplitude):
    return 20 * np.log10(np.maximum(1e-12, amplitude))


def rms(samples):
    return np.sqrt(np.mean(np.square(samples, dtype=np.float64)))


def cents(test, reference):
    return 1200 * np.log2(test / reference)


def interval(signal, start, end):
    return signal[round(start * RATE) : round(end * RATE)]


def onset(signal, expected, width):
    """First 2 ms RMS above -26 dB of the local maximum; allow for tape/MP3 capture offset."""
    start = max(0, round((expected - width) * RATE))
    segment = signal[start : round((expected + width + 0.085) * RATE)].astype(float)
    power = np.convolve(segment**2, np.ones(88) / 88, mode='same')
    crossing = np.flatnonzero(power > power.max() * 10 ** (-26 / 10))
    if not len(crossing) or crossing[0] == 0 and expected > width:
        raise ValueError(f'Unable to isolate note onset near {expected:.3f} s')
    return start + int(crossing[0])


def spectrum(samples):
    # Zero-padding and parabolic interpolation locate stationary partials between FFT bins.
    fft_size = max(65536, 1 << (len(samples) - 1).bit_length())
    mag = abs(np.fft.rfft((samples - samples.mean()) * np.hanning(len(samples)), fft_size))
    return mag, RATE / fft_size


def local_peak(mag, bin_hz, target, width):
    lo, hi = (
        max(1, round((target - width) / bin_hz)),
        min(len(mag) - 1, round((target + width) / bin_hz)),
    )
    index = lo + int(mag[lo : hi + 1].argmax())
    if index == lo or index == hi:
        return index * bin_hz, mag[index]
    a, b, c = np.log(np.maximum(1e-15, mag[index - 1 : index + 2]))
    curvature = a - 2 * b + c
    delta = (a - c) / (2 * curvature) if curvature < -1e-12 else 0
    return (index + delta) * bin_hz, mag[index]


def pitch(mag, bin_hz, nominal):
    # Refine from the first six partials. Filter out weak lines, including a square's even harmonics.
    partials = [
        local_peak(mag, bin_hz, k * nominal, min(0.28 * nominal, 0.055 * k * nominal))
        for k in range(1, 7)
    ]
    amplitudes = np.array([a for _, a in partials])
    weight = amplitudes / amplitudes.max()
    keep = weight > 0.1
    estimates = np.array([f / k for k, (f, _) in enumerate(partials, start=1)])
    return np.average(estimates[keep], weights=weight[keep])


def harmonics(mag, bin_hz, f0, count):
    return np.array([local_peak(mag, bin_hz, k * f0, 0.24 * f0)[1] for k in range(1, count + 1)])


def din_features(x):
    early = db(rms(interval(x, 0.020, 0.100)))
    late = interval(x, 0.550, 0.950)
    mag, width = spectrum(late)
    f0 = pitch(mag, width, 65.4064)
    h = harmonics(mag, width, f0, 24)
    return {
        'pitch': f0,
        'envelope': db(rms(late)) - early,
        'level': db(rms(interval(x, 0.020, 1.20))),
        'early': early,
        'harmonics': db(h / h.max()),
    }


def difference(test, ref):
    usable = ref['harmonics'] >= -45  # Only harmonics actually present in the reference count.
    err = np.maximum(-70, test['harmonics'][usable]) - ref['harmonics'][usable]
    return {
        'pitchCents': cents(test['pitch'], ref['pitch']),
        'envelopeDb': test['envelope'] - ref['envelope'],
        'relativeLevelDb': test['level'] - ref['level'],
        'harmonicShapeDb': float(np.mean(abs(err))),
    }


def measure_din(specs, zip_path, directory):
    calibration, first_takes, repeats, accent = [], {}, [], []
    with zipfile.ZipFile(zip_path) as z:
        for name, notes in specs.items():
            if name in ACID:
                continue
            with wave.open(io.BytesIO(z.read(f'SET-{name}.wav'))) as wav:
                if (
                    wav.getframerate() != RATE
                    or wav.getsampwidth() != 2
                    or wav.getcomptype() != 'NONE'
                ):
                    raise ValueError(f'Unexpected PCM format in SET-{name}.wav')
                x = (
                    np.frombuffer(wav.readframes(wav.getnframes()), '<i2')
                    .reshape(-1, wav.getnchannels())
                    .mean(1)
                    / 32768
                )
            for i, n in enumerate(notes):
                start = onset(x, 1.14 + i * 3, 0.11)
                hardware = din_features(x[start : start + round(1.325 * RATE)])
                recorded = np.fromfile(directory / (n['id'] + '.f32'), '<f4')
                sim = din_features(recorded[onset(recorded, 0, 0.04) :])
                metrics = difference(sim, hardware)
                calibration.append(
                    {
                        'take': n['id'],
                        'sweep': n['sweep'],
                        'knobsPercent': dict(zip(SWEEPS, n['percents'])),
                        'waveform': 'square' if n['controls'][7] else 'saw',
                        'accented': bool(i % 2),
                        'hardwarePitchHz': round(float(hardware['pitch']), 3),
                        'wasmPitchHz': round(float(sim['pitch']), 3),
                        'hardwareLateMinusEarlyDb': round(float(hardware['envelope']), 2),
                        'wasmLateMinusEarlyDb': round(float(sim['envelope']), 2),
                        **metrics,
                    }
                )
                key = (*n['controls'], n['velocity'])
                if key in first_takes:
                    repeats.append(difference(hardware, first_takes[key]))
                else:
                    first_takes[key] = hardware
                if i % 2 == 0:
                    plain_hw, plain_sim = hardware['early'], sim['early']
                else:
                    accent.append((sim['early'] - plain_sim) - (hardware['early'] - plain_hw))
    return calibration, repeats, accent


def first_note(signal, start=0.012, end=0.050):
    mag, width = spectrum(interval(signal, start, end))
    f0 = pitch(mag, width, 116.54094)
    partials = harmonics(mag, width, f0, 60)
    levels = db(partials / partials.max())
    k = np.arange(1, len(partials) + 1)
    raised = np.where((k >= 3) & (levels >= -60), levels + db(k), -np.inf)
    harmonic = int(k[np.argmax(raised)])
    return {'pitch': f0, 'harmonics': levels, 'peak': harmonic * f0, 'harmonic': harmonic}


def measure_acid(paths, directory):
    results = []
    for name, (cutoff, resonance, _) in ACID.items():
        raw = subprocess.check_output(
            [
                'ffmpeg',
                '-v',
                'error',
                '-i',
                paths[name],
                '-ac',
                '1',
                '-ar',
                str(RATE),
                '-f',
                'f32le',
                'pipe:1',
            ]
        )
        x = np.frombuffer(raw, '<f4')
        start = onset(x, 0, 0.055)
        source_note = x[start:]
        recorded = np.fromfile(directory / (name + '.f32'), '<f4')
        rendered_note = recorded[onset(recorded, 0, 0.04) :]
        real, sim = first_note(source_note), first_note(rendered_note)
        mask = real['harmonics'][:24] >= -45
        shape = np.mean(
            abs(np.maximum(-70, sim['harmonics'][:24][mask]) - real['harmonics'][:24][mask])
        )
        row = {
            'clip': name,
            'cutoffPercent': cutoff,
            'resonancePercent': resonance,
            'accentPercent': 100,
            'physicalOnsetMs': round(1000 * start / RATE, 2),
            'physicalPitchHz': round(real['pitch'], 2),
            'wasmPitchHz': round(sim['pitch'], 2),
            'harmonicShapeDb': round(float(shape), 2),
            'comparedHarmonics': int(mask.sum()),
        }
        if resonance:

            def peak_range(note):
                k = [
                    first_note(note, a, b)['harmonic']
                    for a, b in ((0.008, 0.045), (0.012, 0.050), (0.016, 0.055))
                ]
                return [min(k), max(k)]

            row.update(
                physicalPeakHarmonicWindowRange=peak_range(source_note),
                wasmPeakHarmonicWindowRange=peak_range(rendered_note),
                physicalPeakHarmonic=real['harmonic'],
                wasmPeakHarmonic=sim['harmonic'],
                physicalPeakHz=round(real['peak'], 1),
                wasmPeakHz=round(sim['peak'], 1),
                peakDifferenceCents=round(float(cents(sim['peak'], real['peak'])), 1),
            )
        results.append(row)
    return results


def error_summary(values):
    a = np.asarray(values, dtype=float)
    if not len(a) or not np.isfinite(a).all():
        raise ValueError('Missing or non-finite observations')
    return {
        'n': len(a),
        'medianSigned': round(float(np.median(a)), 2),
        'medianAbsolute': round(float(np.median(abs(a))), 2),
        'p90Absolute': round(float(np.percentile(abs(a), 90)), 2),
    }


def describe(rows):
    return {
        k: error_summary([r[k] for r in rows])
        for k in ('pitchCents', 'envelopeDb', 'relativeLevelDb', 'harmonicShapeDb')
    }


def report(cache, directory, wasm, fetch, jobs, details):
    din_digest = 'f6aaeb3361f87ed1f215af1e17905562a11f978b8ed350a8e9e2be514917a450'
    dinsync = verified(cache, 'x0x-reference.zip', DIN_URL, din_digest, fetch)
    acid_urls = {name: 'https://www.acidvoice.com/clone/TB3/' + name + '.mp3' for name in ACID}
    acid = {
        name: verified(cache, name + '.mp3', acid_urls[name], entry[2], fetch)
        for name, entry in ACID.items()
    }
    specs = scores()
    image = directory / 'measured.wasm'
    image.write_bytes(wasm.read_bytes())
    render(specs, image, directory, jobs)
    measured, retakes, accents = measure_din(specs, dinsync, directory)
    # Capture gain isn't known. Align all 400 notes once, preserving differences between settings and accents.
    offset = np.median([r['relativeLevelDb'] for r in measured])
    for row in measured:
        row['relativeLevelDb'] -= offset
    if details:
        details.write_text(json.dumps(measured, indent=2, allow_nan=False) + '\n')
    return {
        'comparison': 'Physical TB-303 recordings versus the factory-trimmed LA-303 WASM voice, driven by MIDI',
        'wasmSha256': sha256(image),
        'renderSampleRateHz': RATE,
        'dinSync': {
            'publisher': 'Din Sync, TB-303 reference recordings for x0xb0x builders (February 2010)',
            'publishedControls': 'https://dinsync.blogspot.com/2010/02/tb-303-reference-recordings-for-x0xb0x.html',
            'audioSource': DIN_URL,
            'zipSha256': din_digest,
            'nRecordings': 25,
            'nNotes': len(measured),
            'nDistinctSettingsIncludingWaveformAndAccent': len(measured) - len(retakes),
            'sourceRelationship': 'Upstream fitted components to this physical unit. All measurements here use the stock 2.3 kHz full-cutoff trim.',
            'midiControls': 'Nearest 7-bit detent for the published rotation. Tuning center 64, volume 76, plain velocity 80, accented 127. Source tuning, volume and trimmers are unknown.',
            'method': 'Low C, 1.325 s gate every 3 s. Acoustic alignment in each signal uses 2 ms RMS at −26 dB of local peak. Pitch from late partials. Envelope = 550–950 ms RMS minus 20–100 ms RMS. Relative level = 20–1200 ms RMS. Harmonic shape = mean absolute difference of normalized late harmonic levels (first 24, reference ≥ −45 dB, modeled floor −70 dB). All level differences use 20 log10 amplitude. Signed differences are WASM minus hardware.',
            'singleGainOffsetRemovedDb': round(float(offset), 2),
            'all': describe(measured),
            'selectedTakes': [
                r for r in measured if r['take'] in ('A1-13', 'C5-05', 'C5-06', 'B3-11', 'E2-16')
            ],
            'bySweptKnob': {s: describe([r for r in measured if r['sweep'] == s]) for s in SWEEPS},
            'earlyAccentLiftErrorDb': error_summary(accents),
            'physicalRetakesAgainstFirstMatchingTake': describe(retakes),
        },
        'acidvoice': {
            'publisher': 'Acidvoice, original Roland TB-303 side of the TB-3 comparison',
            'page': 'https://www.acidvoice.com/tb-3-vs-tb-303.htm',
            'publishedControls': 'https://www.acidvoice.com/images/TB3_Sounds/tb3-accent-problem.png',
            'sources': {s: {'url': u, 'sha256': ACID[s][2]} for s, u in acid_urls.items()},
            'sourceRelationship': 'A second physical unit. Upstream has consulted these recordings. No per-unit trim or ear-matched dial adjustment is applied here.',
            'method': 'Unaccented first B-flat 2, MIDI 46. FFT of a Hann-windowed 12–50 ms interval after onset. Peak = strongest saw-whitened harmonic, third and up, within 60 dB of the strongest partial. Peak frequencies resolve individual harmonics. Harmonic-number ranges show sensitivity to early windows of 8–45, 12–50 and 16–55 ms. Low-resonance take reports pitch and harmonic shape only.',
            'unknowns': 'The publisher labels cutoff, resonance and accent. The test assumes saw, center tuning, zero env mod, 65% decay and MIDI volume 76. The first-note pitch was measured in the audio. The MP3s have unknown input gain and component trims. The measurements compare pitches and relative spectra.',
            'takes': measure_acid(acid, directory),
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        '--references',
        type=Path,
        required=True,
        help='directory outside the source tree for the four original files',
    )
    parser.add_argument(
        '--fetch',
        action='store_true',
        help='download the hash-pinned originals to the reference directory',
    )
    parser.add_argument('--wasm', type=Path, default=ROOT / 'engines/la303_engine.wasm')
    parser.add_argument('--output', type=Path, help='write summary JSON; defaults to stdout')
    parser.add_argument('--details', type=Path, help='optional 400-note measurement table')
    parser.add_argument('--jobs', type=int, default=2, help='parallel recordings to render')
    args = parser.parse_args()
    if not 1 <= args.jobs <= 28:
        parser.error('--jobs must be 1..28')
    args.references.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as working:
        data = report(
            args.references, Path(working), args.wasm, args.fetch, args.jobs, args.details
        )
    encoded = json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + '\n'
    if args.output:
        args.output.write_text(encoded)
    else:
        print(encoded, end='')


if __name__ == '__main__':
    main()
