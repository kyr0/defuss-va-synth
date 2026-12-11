#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Cross-check the decoder and run board-level probes against a local firmware image."""

import argparse
from dataclasses import dataclass
import hashlib
import itertools
import re
import statistics
from pathlib import Path
import subprocess
import tempfile

import disassemble as dis

KEYS = "C Cs D Ds E F Fs G Gs A As B C2 Down Up Accent Slide Clear Function Pitch Time Back Tap".split()
WHITE_KEYS = "C D E F G A B C2".split()
CLOCK = ["clock 1", "frames 500", "clock 0", "frames 500"]
RETURN_ADDRESS = 0x36C


def require(actual, expected, label):
    if actual != expected:
        raise AssertionError(f"{label}: expected {expected!r}, got {actual!r}")


def run_decoder_cases(exe):
    # PCs on both sides of 64/256-byte boundaries, including the final ROM byte.
    pcs = [0x00, 0x3E, 0x3F, 0x40, 0xFE, 0xFF, 0x100, 0x13F, 0x7FF]
    states = list(itertools.product(pcs, range(256), (0, 5, 15), (0, 1)))
    args = [f"{pc} {op} 199 {acc} {skip}" for pc, op, acc, skip in states]
    output = subprocess.run(
        [exe], input="\n".join(args), text=True, capture_output=True, check=True
    ).stdout.splitlines()
    require(len(output), len(states), "single-step native probe count")
    rom = bytearray(dis.SIZE)
    for (pc, op, acc, skipped), line in zip(states, output):
        rom[pc] = op
        rom[dis.advance(pc)] = 199
        ins = dis.decode(rom, pc)
        target, cycles, skip, result_acc, stack, dpl, dph, timer = map(int, line.split())
        label = f"{ins.name} at {pc:03x}, A={acc}, skipped={skipped}"
        target_expected = ins.following
        stack_expected = RETURN_ADDRESS
        if not skipped:
            if ins.name in {"CAL", "CZP", "JMP", "JCP"}:
                target_expected = ins.operand
            elif ins.name == "JPA":
                target_expected = (ins.following & ~63) + 4 * acc
            elif ins.name in {"RT", "RTS"}:
                target_expected = RETURN_ADDRESS
            if ins.name in {"CAL", "CZP"}:
                stack_expected = ins.following
            elif ins.name in {"RT", "RTS"}:
                stack_expected = 0
            if ins.name in {"LI", "CLA"}:
                require(result_acc, ins.operand or 0, label)
            elif ins.name in {"LDI", "LDZ"}:
                require(dph * 16 + dpl, ins.operand, label)
            elif ins.name == "STM":
                require(timer, (ins.operand + 1) * 63, label)
            elif ins.name == "CI":
                require(skip, int(acc == ins.operand), label)
        require((target, cycles, stack), (target_expected, ins.cycles(bool(skipped)), stack_expected), label)
        if skipped:
            require((skip, result_acc), (0, acc), label)
        elif ins.name == "RTS":
            require(skip, 1, label)
        elif ins.name not in dis.SKIPS:
            require(skip, 0, label)
    print(f"decoder: {len(states)} one-instruction runs on the independent core")


def test_listing(rom):
    rows = dis.listing(rom)
    # Reverse the actual bytes column, including operands that wrap within a page.
    records = re.findall(r"^([0-9A-F]{3})([* ])  ([0-9A-F]{2}(?: [0-9A-F]{2})?)  ", rows, re.MULTILINE)
    covered = set()
    for address, _, raw in records:
        pc = int(address, 16)
        for i, value in enumerate(bytes.fromhex(raw)):
            location = dis.advance(pc, i)
            require(value, rom[location], f"listing at {location:03x}")
            covered.add(location)
    require(len(covered), dis.SIZE, "listing byte accounting")
    if hashlib.sha1(rom).hexdigest() == dis.ORIGINAL_SHA1:
        reachable = [int(address, 16) for address, marker, _ in records if marker == "*"]
        require((len(records), len(reachable), max(reachable)), (1743, 1679, 0x7CF), "original control flow")
    print(f"listing: {len(records)} instruction records, {len(covered)} physical bytes")


@dataclass(frozen=True)
class Snapshot:
    dac: int
    gate: int
    accent: int
    slide: int
    iram: tuple
    xram: tuple


def key(name, level):
    return f"key {KEYS.index(name)} {int(level)}"


def press(name, pulses=2):
    return [key(name, 1), *CLOCK * pulses, key(name, 0), *CLOCK * 5]


def snap(board, image, steps):
    result = subprocess.run(
        [board, image], input="\n".join(steps), capture_output=True, text=True, check=True
    )
    out = {}
    for line in result.stdout.splitlines():
        name, frame, pc, dac, gate, accent, slide, iram, xram = line.split()
        require((len(iram), len(xram)), (128, 3072), "snapshot memory sizes")
        out[name] = Snapshot(
            int(dac), int(gate), int(accent), int(slide),
            tuple(int(x, 16) for x in iram), tuple(int(x, 16) for x in xram),
        )
    return out


def set_ram(address, nibble):
    return f"set {address} {nibble}"


def pattern_address(track, section, pattern):
    return 0x400 + (track // 2) * 0x200 + section * 0x100 + pattern * 0x10


def test_patterns(board, image):
    # The 4 groups × 2 sections × 8 patterns must land at the right address.
    for track, section, pattern in itertools.product((0, 2, 4, 6), range(2), range(8)):
        index = pattern_address(track, section, pattern)
        stimuli = [f"track {track}", "mode 2", "boot", "frames 4800",
                   set_ram(index, 9), set_ram(index + 0x80, 4)]
        stimuli += press("Slide" if section else "Accent") + press(WHITE_KEYS[pattern])
        run = snap(board, image, stimuli + ["run 1", "frames 4800", *CLOCK, "snap pitched"])["pitched"]
        require((run.dac, run.gate, run.accent), (32, 1, 1), f"pattern at {index:03x}")

    # Each pitch under all four flag bits. Snapshot on each note's first clock.
    base = pattern_address(0, 0, 0)
    for flags in range(16):
        steps = ["mode 2", "boot", "frames 4800"]
        for pitch in range(13):
            steps.extend([set_ram(base + pitch, pitch), set_ram(base + 0x80 + pitch, flags)])
        steps += [set_ram(base + 13, 14), "run 1", "frames 4800"]
        for pitch in range(13):
            steps += [*CLOCK, f"snap note{pitch}", *CLOCK * 5]
        notes = snap(board, image, steps)
        for pitch in range(13):
            note = notes[f"note{pitch}"]
            octave = 11 if flags & 1 else 35 if flags & 2 else 23
            require((note.dac, note.accent, note.gate),
                    (octave + pitch, int(bool(flags & 4)), 1), f"pitch {pitch} flags {flags:x}")
            require(note.slide, int(pitch > 0 and bool(flags & 8)), f"slide {pitch} flags {flags:x}")

    # First note slides into a repeated pitch (tie); that note releases into a rest.
    for triplet in (False, True):
        period, on = (8, 5) if triplet else (6, 3)
        steps = ["mode 2", "boot", "frames 4800",
                 set_ram(base, 0), set_ram(base + 0x80, 8),
                 set_ram(base + 1, 0), set_ram(base + 2, 15),
                 set_ram(base + 3, 14), set_ram(base + 15, 13 if triplet else 15), "run 1", "frames 4800"]
        for tick in range(3 * period + 1):
            steps += [*CLOCK, f"snap tick{tick}"]
        result = snap(board, image, steps)
        for tick in range(3 * period + 1):
            event, phase = divmod(tick, period)
            expected = int(event in (0, 3) or (event == 1 and phase < on))
            require(result[f"tick{tick}"].gate, expected, f"triplet={triplet} tick {tick + 1}")
    print("patterns: 64 physical addresses, 208 pitch/flag cases, tie/rest/end timing at both clock divisions")


def test_chain(board, image):
    for high, span in (("F", 2), ("G", 0)):
        steps = ["mode 2", "boot", "frames 4800"]
        for pattern in range(8):
            base = pattern_address(0, 0, pattern)
            steps += [set_ram(base, pattern), set_ram(base + 1, 14)]
        for name, level in (("D", 1), (high, 1), (high, 0), ("D", 0)):
            steps += [key(name, level), "frames 2400"]
        steps += ["snap chain", "run 1", "frames 4800"]
        for bar in range(9):
            steps += [*CLOCK * 6, f"snap bar{bar}"]
        notes = snap(board, image, steps)
        require(notes["chain"].iram[0x1D:0x20], (1, span, 0), f"chain D+{high}")
        for bar in range(9):
            row = notes[f"bar{bar}"]
            rank = bar % (span + 1)
            require(row.dac, 24 + rank, f"chain bar {bar}")
            require(row.iram[0x3D:0x40], (1 + rank, span - rank, 0), f"previous chain at {bar}")
    print("chains: same-half range and cross-half priority; sound and internal selectors across 18 bars")


def test_live_transpose(board, image):
    base = pattern_address(0, 0, 0)
    steps = ["mode 2", "boot", "frames 4800", set_ram(base, 0), set_ram(base + 1, 1),
             set_ram(base + 2, 14), set_ram(base + 0x40, 9), set_ram(base + 0x41, 14),
             "run 1", "frames 4800", *CLOCK * 2, key("Pitch", True), "frames 2400",
             key("G", True), "frames 2400", *CLOCK, "snap requested", key("G", False),
             key("Pitch", False), "frames 2400", *CLOCK * 4, "snap oldSecond", *CLOCK * 6,
             "snap first", *CLOCK * 6, "snap second", key("Down", True), key("G", True),
             "frames 4800", *CLOCK, "snap newPattern", key("G", False), key("Down", False),
             "frames 2400", *CLOCK * 5, "snap committed"]
    states = snap(board, image, steps)
    require((states["requested"].iram[0x1F], states["requested"].iram[0x2F]), (7, 0), "queued live transpose")
    require([states[k].dac for k in ("oldSecond", "first", "second")], [24, 30, 31], "audible live transpose")
    require(states["newPattern"].iram[0x1D:0x20], (4, 0, 0), "G pattern clears transpose")
    require(states["committed"].dac, 32, "new pattern, unshifted")
    print("live transpose: PITCH+G applies seven semitones at the boundary; DOWN+G selects pattern 5")


def test_indicators(board, image):
    def lights(steps):
        lines = subprocess.run([board, image], input="\n".join(steps), capture_output=True,
                               text=True, check=True).stdout.splitlines()
        return {row.split()[0]: {i for i, v in enumerate(row.split()[3:]) if float(v) > 0.5}
                for row in lines}

    # Wait 300 ms for the physical hold filters after each panel change.
    for index, name in enumerate(KEYS[:13]):
        states = lights(["mode 2", "boot", "frames 4800", key("Pitch", True), "frames 2400",
                         key(name, True), "frames 16800", "leds pitch"])
        require(states["pitch"], {index, 17}, f"keyboard LED for {name} with PITCH held")

    steps = ["mode 2", "boot", "frames 4800"]
    for name, level in (("D", 1), ("F", 1), ("D", 0), ("F", 0)):
        steps += [key(name, level), "frames 2400"]
    steps += ["frames 14400", "leds phase0", *CLOCK * 12, "frames 14400", "leds phase1",
              *CLOCK * 12, "frames 14400", "leds phase2"]
    states = lights(steps)
    require(states["phase0"], {4, 5, 15, 19}, "D-F chain, flashing D off")
    require(states["phase1"], {2, 4, 5, 15, 19}, "D-F chain, flashing D on")
    require(states["phase2"], states["phase0"], "D-F full blink cycle")
    print("indicators: all 13 pitch keys with PITCH held and all lights of the D-F chain over a full beat")


def measure_latency(board, image):
    for mode, name in enumerate(("Track Write", "Track Play", "Pattern Play", "Pattern Write")):
        onset, release, width = [], [], []
        for offset in range(432):
            start = 9600 + offset
            stimulus = [f"mode {mode}", "track 0", "boot", "frames 4800", "set 1024 4",
                        "run 1", f"frames {4800 + offset}", "trace 1", *CLOCK * 5]
            lines = subprocess.run([board, image], input="\n".join(stimulus), text=True,
                                   capture_output=True, check=True).stdout.splitlines()
            events = [tuple(map(int, row.split()[1:])) for row in lines]
            latch = next(e for e in events if e[1] == 1 and e[2] == 27)
            gate_off = next(e for e in events if e[0] > latch[0] and e[3] == 0)
            slide_off = next(e for e in events if e[0] > latch[0] and e[5] == 0)
            onset.append(latch[0] - start)
            release.append(gate_off[0] - start - 3000)
            width.append(slide_off[0] - latch[0])
        def stats(samples):
            return f"{min(samples)}/{statistics.median(samples):g}/{max(samples)}"
        print(f"{name}, 48 kHz frames min/median/max: onset {stats(onset)}, "
              f"release {stats(release)}, PI1 pulse {stats(width)}")


def test_time_workflows(board, image):
    # The first pitch slides into the same pitch, and the third slot is silent.
    pitches = [0, 0, 15, 4, 7, 9, 14]
    flags = [8, 0, 0, 8, 2, 4, 0]
    steps = ["mode 3", "track 0", "boot", "frames 9600"]
    for i, (pitch, flag) in enumerate(zip(pitches, flags)):
        steps.extend([set_ram(0x400 + i, pitch), set_ram(0x480 + i, flag)])
    steps += [key("Time", 1), "frames 2400", key("Time", 0), "frames 2400"]
    for i in range(6):
        steps += [key("Tap", 1), "frames 2400", f"snap on{i}",
                  key("Tap", 0), "frames 2400", f"snap off{i}"]
    states = snap(board, image, steps)
    for i, row in enumerate((1, 2, 4, 1, 1, 1)):
        high, low = states[f"on{i}"], states[f"off{i}"]
        require((high.iram[0x0D], high.gate), (row, 0), f"review LED/gate {i}")
        require(low.iram[0x0D], 4 if i == 5 else 0, f"review release {i}")
    require(states["off5"].iram[0x02], 8, "return to NORMAL after last release")

    for gesture, expected_pitch, expected_flags in (
        ("none", "ffffffffe", "000000000"),
        ("tap", "f0ffffffe", "000000000"),
        ("hold", "f000ffffe", "088000000"),
        ("sustain", "f00000ffe", "088880000"),
    ):
        steps = ["mode 3", "track 0"]
        for i, pitch in enumerate((0, 2, 4, 5, 7, 9, 11, 12, 14)):
            steps.append(set_ram(0x400 + i, pitch))
        steps += [
            "boot", "frames 9600", key("C", 1), "frames 2400", key("C", 0), "frames 2400",
            "run 1", "frames 4800", key("Clear", 1), "frames 2400", *CLOCK,
            key("Clear", 0), "frames 2400",
        ]
        for tick in range(95):
            if tick == 7 and gesture != "none":
                steps += [key("Tap", 1), "frames 2400"]
            if tick == 8 and gesture == "sustain":
                steps += [key("D", 1), "frames 2400"]
            if ((tick == 8 and gesture in ("tap", "sustain")) or
                    (tick == 25 and gesture == "hold")):
                steps += [key("Tap", 0), "frames 2400"]
            if tick == 34 and gesture == "sustain":
                steps += [key("D", 0), "frames 2400"]
            steps += CLOCK
        result = snap(board, image, steps + ["snap complete"])["complete"]
        def nibbles(hex_string):
            return tuple(int(c, 16) for c in hex_string)
        require(result.xram[0x400:0x409], nibbles(expected_pitch), f"{gesture} transcription pitches")
        require(result.xram[0x480:0x489], nibbles(expected_flags), f"{gesture} transcription flags")
        require(bool(result.iram[0x79] & 8), gesture == "none", f"{gesture} metronome still armed")
    print("TIME: 6 held/released review steps and 4 real-time CLEAR/TAP/sustain transcriptions")


def test_tap_waits_for_clock(board, image):
    pitches = (3, 5, 7, 9, 10, 11, 12, 1, 14)
    pattern = [set_ram(0x400 + i, value) for i, value in enumerate(pitches)]
    for division in (6, 8):
        start = ["mode 3", "track 0", *pattern, set_ram(0x40f, 13 if division == 8 else 15),
                 "boot", "frames 9600", key("C", 1), "frames 2400", key("C", 0), "frames 2400",
                 "run 1", "frames 4800", key("Clear", 1), "frames 2400", *CLOCK,
                 key("Clear", 0), "frames 2400"]
        for phase in range(division * 2):
            steps = [*start, *CLOCK * phase, "frames 4800", "trace 1", key("Tap", 1),
                     "frames 9600", key("Tap", 0), "frames 9600", "snap stopped",
                     key("Tap", 1), *CLOCK * 5, key("Tap", 0), *CLOCK * 3]
            output = subprocess.check_output([board, image], input="\n".join(steps), text=True)
            before, marker, after = output.partition("stopped ")
            require(bool(marker), True, "clock-stall checkpoint")
            require(before, "", f"external clock stopped at division {division}, phase {phase}")
            # The first staged pitch (3) latches as DAC 26 once clocks resume.
            notes = [int(line.split()[3]) for line in after.splitlines() if line.startswith("event ")]
            require(26 in notes, True, f"TAP audition after clock restart at phase {phase}")
    print("TAP audition: 28 stopped/restarted external-clock phases")


def test_tracks(board, image):
    for track in range(7):
        steps = ["mode 0", f"track {track}", "boot", *CLOCK * 12,
                 *press("Clear"), "run 1", *CLOCK * 6]
        # Use a distinct pattern in each group of 64, so capped rows expose real writes.
        for bar in range(256):
            steps += press(("D", "E", "F", "G")[bar // 64])
            if bar == 1:
                steps += [key("Pitch", 1), *CLOCK * 3, *press("G"), key("Pitch", 0), *CLOCK * 3]
            if bar == 0x11:
                steps += press("Back", 8)
            if bar == 0x28:
                steps += press("Clear", 8)
            steps += [*press("Tap"), f"snap bar{bar}"]
        result = snap(board, image, steps)
        initial = [0] * 3072
        for bar in range(256):
            physical_track = min(6, track + bar // 64)
            address = ((bar // 16) % 4) * 0x100 + physical_track * 16 + bar % 16
            initial[address] = bar // 64 + 1
            initial[address + 0x80] = 7 if bar == 1 else 0
            if bar == 0x11:
                initial[0x378 + track] = 1
                initial[0x3F8 + track] = 1
            if bar == 0x28:
                initial[0x370 + track] = 8
                initial[0x3F0 + track] = 2
            row = result[f"bar{bar}"]
            for address in range(0x400):
                if row.xram[address] != initial[address]:
                    raise AssertionError(
                        f"track {track + 1}, bar {bar + 1}: XRAM[{address:03x}] "
                        f"expected {initial[address]:x}, got {row.xram[address]:x}"
                    )
        require(result["bar0"].iram[0x25], track, "selected track")
    print("tracks: all 1024 song RAM nibbles after each of 1792 panel writes; transpose, D.C., segno, extended measures")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lemus", type=Path, help="Use a standalone Lemus checkout in place of the vendored board core")
    parser.add_argument("--rom", type=Path, help="Optional 2048-byte binary or ZIP for musical board probes")
    parser.add_argument("--timing", action="store_true", help="Also sweep 432 clock phases in all four modes")
    parser.add_argument("--cxx", default="c++")
    args = parser.parse_args()
    if args.timing and not args.rom:
        parser.error("--timing requires --rom")
    if args.lemus:
        core = args.lemus.resolve() / "machines/tb303/core"
    else:
        core = dis.HERE.parents[2] / "vendor/lemus-tb303"
    if not (core / "ucom43.cpp").is_file():
        parser.error(f"Cannot find ucom43.cpp in {core}")
    with tempfile.TemporaryDirectory() as temporary:
        temp = Path(temporary)
        def compile_tool(source, companion):
            exe = temp / source
            subprocess.run(
                [args.cxx, "-std=c++17", "-O2", "-I", core, dis.HERE / f"{source}.cpp",
                 core / "ucom43.cpp", *companion, "-o", exe], check=True
            )
            return exe
        run_decoder_cases(compile_tool("observe_op", []))
        if args.rom:
            image = dis.read_image(args.rom)
            test_listing(image)
            binary = temp / "input.bin"
            binary.write_bytes(image)
            exe = compile_tool("observe", [core / "machine.cpp"])
            print(f"board firmware SHA-1 {hashlib.sha1(image).hexdigest()}")
            test_patterns(exe, binary)
            test_chain(exe, binary)
            test_live_transpose(exe, binary)
            test_indicators(exe, binary)
            test_time_workflows(exe, binary)
            test_tap_waits_for_clock(exe, binary)
            test_tracks(exe, binary)
            if args.timing:
                measure_latency(exe, binary)


if __name__ == "__main__":
    main()
