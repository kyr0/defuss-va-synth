# SPDX-License-Identifier: GPL-3.0-only
"""Measure two laps of each factory arrangement on the native uCOM-43 board."""
from math import ceil
from statistics import median

from controller import build, trace
from factory import specification

RATE = 192_000
SIGNALS = ('pitchDAC', 'gate', 'accent', 'slide', 'strobedPitchDAC')


def observe(board, rom, program):
    bus = trace(board, rom, program, RATE)
    start = bus['mark'][0]
    last_pitch, last_accent = start[1:3]
    pitch_changes, accent_changes, strobes = [], [], []
    for frame, pitch, accent in bus['strobe']:
        # A repeated pitch still strobes the latch, even if its output holds the same value.
        strobes.append((frame, pitch))
        if pitch != last_pitch:
            pitch_changes.append((frame, pitch))
        if accent != last_accent:
            accent_changes.append((frame, accent))
        last_pitch, last_accent = pitch, accent
    return dict(pitchDAC=pitch_changes, gate=bus['gate'], accent=accent_changes,
                slide=bus['slide'], strobedPitchDAC=strobes)


def measure_native(presets, original_path, libre_path, work_dir):
    board = work_dir / 'preset-cycle-board'
    build(None, board)
    differences = {name: [] for name in SIGNALS}
    timing = {name: [] for name in SIGNALS}
    ref_counts = dict.fromkeys(SIGNALS, 0)
    libre_counts = dict.fromkeys(SIGNALS, 0)
    for preset, score in zip(presets, specification(presets), strict=True):
        bpm = preset['bpm']
        steps_per_beat = 3 if preset.get('triplet') else 4
        duration = round(RATE * 60 * 2 * len(preset['steps']) / (bpm * steps_per_beat))
        pattern, = (command for command in score['program'] if command.startswith('pattern '))
        program = [pattern, 'mode 2', 'track 0', f'bpm {bpm}', 'reset',
                   f'ticks {RATE // 4}', 'mark', 'capture 1', 'run 1', f'ticks {duration}']
        reference = observe(board, original_path, program)
        libre = observe(board, libre_path, program)
        for name in SIGNALS:
            left, right = reference[name], libre[name]
            ref_counts[name] += len(left)
            libre_counts[name] += len(right)
            if [value for _, value in left] != [value for _, value in right]:
                differences[name].append(preset['name'])
                continue
            timing[name].extend(abs(b[0] - a[0]) for a, b in zip(left, right))

    def milliseconds(frames):
        return round(frames * 1000 / RATE, 6)

    per_signal = {}
    for name in SIGNALS:
        offsets = sorted(timing[name])
        per_signal[name] = dict(
            matchedArrangements=len(presets) - len(differences[name]), mismatch=differences[name],
            referenceEdges=ref_counts[name], libreEdges=libre_counts[name],
            worstMs=milliseconds(offsets[-1]) if offsets else None,
            medianMs=milliseconds(median(offsets)) if offsets else None,
            p95Ms=milliseconds(offsets[ceil(0.95 * len(offsets)) - 1]) if offsets else None,
        )
    return dict(samplesPerSecond=RATE, comparedObservations=sum(map(len, timing.values())),
                allFivePerSignalValueSequencesMatchForAll24=len(presets) == 24 and not any(differences.values()),
                perSignal=per_signal)
