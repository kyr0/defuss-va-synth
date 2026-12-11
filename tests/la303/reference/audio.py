"""Measure the shipped LA-303 WASM voice against the pinned native circuit at equal panel positions."""
import argparse
from array import array
import hashlib
import json
import math
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile

import factory
from controller import build as build_board
from source import HERE, PROJECT, REV, SHA1, reference_source

PANEL = ["tune", "cutoff", "resonance", "envMod", "decay", "accent", "volume", "waveform"]
# Whole-take PCM residual against native RMS, peak per sample at digital full scale, and
# whole-take energy. The residual ratio also penalizes a shifted oscillator or late note.
LIMITS = {"residualDb": -36., "peakDifference": .02, "levelDifferenceDb": .2}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def cases(presets):
    rows = []
    base = [64,80,74,56,60,96,98,0]

    def case(name, rate, pots, performance=None):
        if performance is None:
            performance=[(5,.015,0),(1,36,81),(5,.12,0),(2,36,0),(5,.05,0),
                         (1,43,117),(5,.12,0),(2,43,0),(5,.06,0)]
        events=[[0,i,v] for i,v in enumerate(pots)]+[
            [op,round(a*rate) if op==5 else a,b] for op,a,b in performance]
        rows.append(dict(id=name,rate=rate,events=events))

    for rate in (32000,44100,48000,88200,96000,192000):
        for wave in (0,1): case(f"rate-{rate}-wave-{wave}",rate,base[:7]+[wave])
    for n,key in enumerate(PANEL[:-1]):
        values = (0,16,48,64,96,127) if n!=6 else (1,16,48,64,96,127)
        for val in values:
            p=base.copy();p[n]=val
            case(f"sweep-{key}-{val}",48000,p)
    for midi in (24,30,36,38,43,48,60,72,84):
        for wave in (0,1):
            case(f"pitch-{midi}-wave-{wave}",44100,base[:7]+[wave],
                 [(1,midi,99),(5,.19,0),(2,midi,0),(5,.04,0),(1,midi,100),(5,.19,0)])
    for rate in (44100,48000,96000):
        for velocity in (63,99,100,127):
            case(f"overlap-{rate}-{velocity}",rate,base,[
                (1,36,velocity),(5,.085,0),(1,43,118),(5,.1,0),(2,43,0),(5,.05,0),
                (2,36,0),(1,36,100),(5,.09,0),(3,0,127),(2,36,0),(1,36,101),
                (5,.07,0),(3,0,0),(2,36,0),(5,.08,0)])
    for i, preset in enumerate(presets):
        case(f"factory-{i:02}", 48000, [preset["patch"][k] for k in PANEL])
        rows[-1]["name"] = preset["name"]
        rows[-1]["genre"] = preset["genre"]
    return rows


def measure(native_file, wasm_file, rate, spectra):
    ref_bytes, candidate_bytes = native_file.read_bytes(), wasm_file.read_bytes()
    if not ref_bytes or len(ref_bytes) != len(candidate_bytes):
        raise ValueError(f"{wasm_file}: mismatched PCM length")
    native, wasm = array('f'), array('f')
    native.frombytes(ref_bytes)
    wasm.frombytes(candidate_bytes)
    if sys.byteorder != "little":
        wasm.byteswap()
    ref_energy = math.fsum(x*x for x in native)
    candidate_energy = math.fsum(x*x for x in wasm)
    identical = ref_bytes == candidate_bytes if sys.byteorder == "little" else native == wasm
    if not math.isfinite(ref_energy + candidate_energy) or ref_energy / len(native) < 1e-16:
        raise ValueError(f"{native_file}: invalid reference or candidate samples")
    peak = residual = 0.
    if not identical:
        residual = math.fsum((a-b)**2 for a, b in zip(native, wasm)) / ref_energy
        peak = max(abs(a-b) for a, b in zip(native, wasm))
    residual_db = 10*math.log10(max(1e-30, residual))
    level_error = abs(10*math.log10(max(1e-30, candidate_energy/ref_energy)))
    passed = (residual_db <= LIMITS["residualDb"] and peak <= LIMITS["peakDifference"]
              and level_error <= LIMITS["levelDifferenceDb"])
    shape = [0., 0., 0.]
    if not identical:
        shape = [round(float(x), 8) for x in subprocess.check_output(
            [spectra, native_file, wasm_file, str(rate)], text=True).split()]
    return dict(envelopeErrorPercent=shape[0], stftMagnitudeErrorPercent=shape[1], meanSpectrumErrorPercent=shape[2],
                frames=len(native), referenceRms=round(math.sqrt(ref_energy/len(native)),9),
                candidateRms=round(math.sqrt(candidate_energy/len(native)),9), bitIdentical=identical,
                residualDb=round(residual_db,4), peakDifference=round(peak,9),
                levelDifferenceDb=round(level_error,5), passed=passed)


def render_native(exe, directory, scores):
    stream = ''.join(f"{r['id']} {r['rate']} {len(r['events'])}\n"+''.join(
        f"{op} {x} {y}\n" for op,x,y in r['events']) for r in scores)
    subprocess.run([exe, directory], input=stream, text=True, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--lemus', type=Path, help='optional pristine checkout or directory of pinned core sources')
    parser.add_argument('--wasm', type=Path, default=PROJECT/'engines/la303_engine.wasm')
    parser.add_argument('--firmware', type=Path, default=PROJECT/'firmware/la303.bin',
                        help='candidate ROM used for high-rate native inspection of the same factory arrangements')
    parser.add_argument('--catalog', type=Path, default=PROJECT/'src/la303', help='directory of the production TS Device and preset catalog')
    parser.add_argument('--report', type=Path, required=True)
    parser.add_argument('--voice-only', action='store_true', help='only render the direct-MIDI voice tests including all factory patches')
    parser.add_argument('--original', type=Path, help='verify captured pin traces live and run the sequenced positive control with this original in WASM')
    parser.add_argument('--capture', type=Path, help='write factory pin fixture using the supplied original')
    parser.add_argument('--strict', action='store_true', help='exit nonzero on any failed PCM or pin comparison')
    args = parser.parse_args()
    if args.capture and (not args.original or args.voice_only): parser.error('Capture requires the original controller and sequenced tests')
    if args.original and hashlib.sha1(args.original.read_bytes()).hexdigest() != SHA1: parser.error('Incorrect controller dump')
    core = reference_source(args.lemus)
    presets = factory.catalog(args.catalog)
    scores = cases(presets)
    manifest = json.dumps(scores, separators=(',',':'))
    seq = factory.specification(presets)
    report = dict(schema=2, native='Lemus factory circuit with measured full-cutoff law at 2300 Hz and factory TM3 at 500 Hz',
                  lemus=REV, directStimulusSha256=digest(manifest.encode()),
                  thresholds=LIMITS, residualDbFloor=-300, pinTimingToleranceMs=2,
                  factoryBankSha256=digest(json.dumps(presets, sort_keys=True).encode()))
    with tempfile.TemporaryDirectory() as work:
        work = Path(work)
        wasm = work / 'la303_engine.wasm'
        shutil.copyfile(args.wasm, wasm)
        report['wasmSha256'] = digest(wasm.read_bytes())
        n, w = work/'native', work/'wasm'
        n.mkdir(); w.mkdir()
        (work/'scores.json').write_text(manifest)
        exe = work/'voice'
        subprocess.run(['c++','-std=c++17','-O2','-fno-fast-math','-I',core,HERE/'voice.cpp',
                        core/'voice.cpp',core/'oversampler.cpp','-o',exe],check=True)
        spectra = work/'spectral'
        subprocess.run(['c++','-std=c++17','-O2',HERE/'spectral.cpp','-o',spectra],check=True)
        render_native(exe, n, scores)
        subprocess.run(['node',HERE/'render.mjs',wasm,work/'scores.json',w],check=True)
        rows = [dict(id=r['id'], rate=r['rate'], **({'name':r['name'],'genre':r['genre']} if 'name' in r else {}),
                     **measure(n/(r['id']+'.f32'),w/(r['id']+'.f32'),r['rate'],spectra)) for r in scores]
        direct = report['directMidi'] = dict(passed=sum(r['passed'] for r in rows),total=len(rows),
            bitIdentical=sum(r['bitIdentical'] for r in rows),frames=sum(r['frames'] for r in rows),cases=rows)
        all_passed = direct['passed'] == len(rows)
        print(f"Direct MIDI: {direct['passed']}/{len(rows)} PCM, {direct['bitIdentical']} byte-identical; {direct['frames']} frames", flush=True)
        if not args.voice_only:
            board = work/'board'
            build_board(args.lemus, board)
            candidate = work/'native-candidate.bin'
            shutil.copyfile(args.firmware, candidate)
            if candidate.stat().st_size != 2048: raise ValueError('Expected a 2048-byte controller image')
            pins, high_pins = factory.get_reference(seq, board, args.original, args.capture)
            high = report['nativeFactoryPins384k'] = factory.native_diagnostic(seq, high_pins, board, candidate)
            all_passed &= high['pinTimingMatches'] == len(seq)
            print(f"Native 384 kHz: {high['pinTimingMatches']}/{len(seq)} pin traces within 2 ms",flush=True)
            native_scores = [dict(id=r['id'], rate=r['rate'], events=factory.native_performance(
                [presets[r['index']]['patch'][p] for p in PANEL], pins[r['id']], r['pre']+r['playing']+r['tail'])) for r in seq]
            render_native(exe, n, native_scores)
            for name, image in [('embeddedSequencer', None), *([('originalPositiveControl', args.original)] if args.original else [])]:
                dest = work/name
                factory.render_application(seq, args.catalog, wasm, work, dest, image)
                group = report[name] = factory.results(seq, pins, n, dest, lambda a,b,rate: measure(a,b,rate,spectra))
                print(f"{name}: {group['passedPcm']}/{len(seq)} PCM, {group['pinValuesMatch']} pins, {group['pinTimingMatches']} pins within 2 ms", flush=True)
                all_passed &= group['passedPcm'] == group['pinTimingMatches'] == len(seq)
    if presets != factory.catalog(args.catalog):
        raise ValueError('Production catalog changed while running')
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report,indent=2)+'\n')
    return int(args.strict and not all_passed)


if __name__ == '__main__':
    raise SystemExit(main())
