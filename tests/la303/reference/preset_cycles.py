# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "scipy==1.17.0"]
# ///
# SPDX-License-Identifier: GPL-3.0-only
"""Measure two laps of each LA-303 preset against a locally supplied original mask ROM.

From the built checkout, with Node 24 and a C++17 compiler installed:
    uv run --script tests/la303/reference/preset_cycles.py --original ~/Downloads/tb303.zip
If the pinned NumPy and SciPy versions are already installed, python3 can run this script directly.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import wave

import numpy as np
import scipy
from scipy.signal import welch

from local_mask import read_original
from preset_cycle_pins import measure_native
from source import HERE, PROJECT, REV

FIRMWARE = PROJECT / 'firmware/la303.bin'
ENGINE = PROJECT / 'engines/la303_engine.wasm'
PACKAGED_ENGINE = PROJECT / 'dist/la303_engine.wasm'

RATE = 48000
LOOPS = 2
WINDOW = 4096
BAND_FLOOR_DB = -45
CENTRES = 1000 * 2 ** (np.arange(-16, 13) / 3)
BAND_EDGE = 2 ** (1 / 6)


def pcm_measurements(path):
    """Return full-take peak/RMS, normalized first-difference RMS, and band powers."""
    samples = np.fromfile(path, dtype='<f4').astype(np.float64)
    energy = np.sum(samples * samples)
    if not np.isfinite(energy) or energy <= 0:
        raise ValueError(f'Empty, silent or non-finite signal in {path.name}')
    rms = np.sqrt(np.mean(samples * samples))
    changes = np.diff(samples, prepend=0.0)
    metrics = {
        'peak': float(np.max(np.abs(samples))),
        'rms': float(rms),
        'normalizedFirstDifferenceRms': float(np.sqrt(np.sum(changes ** 2) / energy)),
    }
    hz, psd = welch(samples, fs=RATE, window='hann', nperseg=WINDOW, noverlap=WINDOW // 2,
                    detrend=False, scaling='density')
    # Constant FFT-bin width cancels from the band ratios and the relative power floor.
    band_power = np.array([psd[(hz >= centre / BAND_EDGE) & (hz < centre * BAND_EDGE)].sum()
                           for centre in CENTRES])
    return metrics, band_power


def spectrum_report(presets, work):
    rows = []
    pooled = []
    for i, patch in enumerate(presets):
        reference, ref_power = pcm_measurements(work / f'{i}-reference.f32')
        libre, libre_power = pcm_measurements(work / f'{i}-libre.f32')
        retained = ref_power > ref_power.max() * 10 ** (BAND_FLOOR_DB / 10)
        absolute = np.abs(10 * np.log10(libre_power[retained] / ref_power[retained]))
        pooled.extend(absolute)
        rows.append({'name': patch['name'], 'genre': patch['genre'], 'retainedBands': int(retained.sum()),
                     'reference': reference, 'libre': libre, 'medianAbsDb': float(np.median(absolute)),
                     'p95AbsDb': float(np.quantile(absolute, .95)), 'maxAbsDb': float(np.max(absolute))})
    method = {'sampleRate': RATE, 'cyclesPerPreset': LOOPS,
              'welchWindow': 'periodic Hann, 4096 samples, 2048 overlap, power spectral density, no detrending',
              'bands': '1/3-octave, centres 1000*2^(k/3) Hz for k=-16..12',
              'referenceBandCutoffDb': BAND_FLOOR_DB, 'numpy': np.__version__, 'scipy': scipy.__version__}
    summary = {'pairedBands': len(pooled), 'medianAbsDb': float(np.median(pooled)),
               'p95AbsDb': float(np.quantile(pooled, .95)), 'maxAbsDb': float(np.max(pooled))}
    return rows, {'method': method, 'summary': summary}


def listening_report(work):
    takes = []
    for index in range(2):
        path = work / f'audition-{index}.wav'
        subprocess.run(['node', PROJECT / 'scripts/la303-audition.mjs', '--output', path],
                       cwd=PROJECT, check=True, stdout=subprocess.DEVNULL)
        takes.append(path)
    first, second = (path.read_bytes() for path in takes)
    if first != second:
        raise ValueError('Two independent public-API renderings produced different WAV files')
    digest = hashlib.sha256(first).hexdigest()
    with wave.open(str(takes[0]), 'rb') as wav:
        return {'name': f'defuss-la303-factory-{digest[:10]}.wav', 'sha256': digest,
                'identicalIndependentRenderings': len(takes), 'sampleRate': wav.getframerate(),
                'channels': wav.getnchannels(), 'bits': wav.getsampwidth() * 8,
                'frames': wav.getnframes(), 'durationSeconds': wav.getnframes() / wav.getframerate()}


def measure(source, work):
    original = read_original(source)
    candidate = FIRMWARE.read_bytes()
    engine = ENGINE.read_bytes()
    if engine != PACKAGED_ENGINE.read_bytes() or candidate not in engine or original in engine:
        raise ValueError('The packaged reactor must embed the selected libre ROM and match engines/la303_engine.wasm')
    original_path = work / 'original.bin'
    original_path.write_bytes(original)
    capture = json.loads(subprocess.check_output(['node', HERE / 'preset_cycle_render.mjs', original_path, work],
                                                 cwd=PROJECT))
    presets, rows = capture['presets'], capture['rows']
    per_preset, spectrum = spectrum_report(presets, work)
    metric_names = ['peakDbDifference', 'rmsDbDifference', 'firstDifferenceDbDifference']

    def rms_range(role):
        values = [entry[role]['rms'] for entry in per_preset]
        return [min(values), max(values)]

    return {
        'factoryPresets': len(presets), 'loopsPerPreset': LOOPS,
        'vcoVcfVca': ('Stock shipped WASM voice with original versus embedded libre code running on the same board. '
                      f'Separate native timing check uses unmodified upstream Lemus board {REV}.'),
        'originalRomSha256': hashlib.sha256(original).hexdigest(),
        'libreRomSha256': hashlib.sha256(candidate).hexdigest(),
        'engineSha256': hashlib.sha256(engine).hexdigest(),
        'application48k': {
            'totalQuarterAndThreeQuarterStepChecks': sum(r['checks'] for r in rows),
            'probeFields': ['pitch DAC', 'gate', 'accent', 'slide', 'cumulative strobe count'],
            'logicDifferences': sum(r['differences'] for r in rows),
            'maximumAbsoluteDbDifferences': {m: max(r[m] for r in rows) for m in metric_names},
            'thirdOctavePsd': spectrum, 'referenceRmsRangeFS': rms_range('reference'),
            'libreRmsRangeFS': rms_range('libre'),
        },
        'native192k': measure_native(presets, original_path, FIRMWARE, work),
        'listeningFile': listening_report(work), 'perPreset': per_preset,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--original', type=Path, required=True, help='local original controller ROM or its ZIP')
    parser.add_argument('--report', type=Path, default=PROJECT / 'evidence/la303-preset-cycles.json')
    args = parser.parse_args()
    destination = args.report.expanduser()
    protected = (args.original.expanduser(), FIRMWARE, ENGINE, PACKAGED_ENGINE)
    try:
        for path in protected:
            if destination.resolve() == path.resolve() or (
                    destination.exists() and path.exists() and destination.samefile(path)):
                parser.error(f'--report would overwrite an input file: {path}')
        with tempfile.TemporaryDirectory(prefix='la303-preset-cycles-') as scratch:
            report = measure(args.original, Path(scratch))
        payload = (json.dumps(report, indent=2, allow_nan=False) + '\n').encode('utf-8')
        destination.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=destination.parent) as staging:
            output = Path(staging) / 'report.json'
            output.write_bytes(payload)
            output.replace(destination)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f'{parser.prog}: {error}\n')
    print(f'{hashlib.sha256(payload).hexdigest()}  {destination}')


if __name__ == '__main__':
    main()
