"""Physical inputs to the pinned µPD650C board. Time is 1/48000 s and notes are panel key numbers."""
from itertools import product

WHITE = [0, 2, 4, 5, 7, 9, 11, 12]
DOWN, UP, ACCENT, SLIDE, CLEAR, FUNCTION, PITCH, TIME, BACK, TAP = range(13, 23)


def wait(ms):
    return [f"ticks {round(ms * 48)}"]


def key(k, down, ms=50):
    return [f"key {k} {int(down)}", *wait(ms)]


def press(k):
    return key(k, True) + key(k, False)


def chord(k, other):
    return key(k, True) + press(other) + key(k, False)


def pattern(g, s, p, steps, triplet=False):
    data = " ".join(f"{key} {flags} {time}" for key, flags, time in steps)
    return f"pattern {g} {s} {p} {int(triplet)} {data}"


def start(mode=2, track=0):
    return [f"mode {mode}", f"track {track}", "reset", *wait(200), "mark", "capture 1"]


def playback(ms):
    return ["run 1", *wait(ms), "mark", "run 0", *wait(100), "mark"]


def library():
    # A unique pair of pitches/flags at every physical address makes aliased group, section
    # or slot selection visible in the output notes even if the driver leaves RAM untouched.
    return [
        pattern(g, s, p, [(1 + g, s * 4, 0), (p + s * 3, 0, 0)])
        for g, s, p in product(range(4), range(2), range(8))
    ]


def track_address(track, measure):
    # The low four measure bits are PD, the next two select an E page, the
    # high two extend the F track address into the neighboring track's memory.
    return ((measure >> 4) & 3) * 0x100 + (track + (measure >> 6)) * 0x10 + (measure & 15)


def bar_number(measure):
    digits = [UP, *WHITE, DOWN]
    hundreds, remainder = divmod(measure, 100)
    keys = [ACCENT if hundreds == 1 else SLIDE] if hundreds else []
    if remainder >= 10 or hundreds:
        keys.append(digits[remainder // 10])
    keys.append(digits[remainder % 10])
    seq = key(FUNCTION, True)
    for k in keys:
        seq += press(k)
    return seq + key(FUNCTION, False)


def more_cases():
    # Pattern slot, section and measure transpose form distinct bus signatures
    # on either side of IC5 pages. All these stimuli also use real front-panel keys.
    result = {}
    one_step = [
        pattern(g, s, p, [(1 + p + (2 if s else 0), (g & 1) | (s << 2), 0)])
        for g, s, p in product(range(4), range(2), range(8))
    ]
    for t in range(7):
        last = min(256, (7 - t) * 64) - 1
        state = [*one_step, f"ram {0x370+t} {last & 15}", f"ram {0x3f0+t} {last >> 4}"]
        for bar in range(last + 1):
            addr = track_address(t, bar)
            slot = (bar * 5 + bar // 16 * 3 + bar // 64 + 2) % 16
            transpose = (3 * bar + bar // 64) % 13
            state += [f"ram {addr} {slot}", f"ram {addr + 128} {transpose}"]
        state += ["bpm 300", *start(1, t)]
        for target in (15, 63, 127, 191, 254):
            if target > last: continue
            state += bar_number(target) + ["mark", *playback(195)]
        result[f"track-boundaries-{t+1}"] = state
    for t in (0, 3, 6):
        base = [*one_step, f"ram {0x370+t} 9", f"ram {0x378+t} 4"]
        for b in range(12):
            addr = track_address(t, b)
            base += [f"ram {addr} {(b * 5 + 2) % 16}", f"ram {addr + 128} {b % 13}"]
        base += ["bpm 240", *start(0, t), *bar_number(3), "mark"]
        for operation, k in (("insert", 3), ("delete", 1)):
            seq = base + chord(FUNCTION, k) + ["mark"]
            if operation == "insert":
                seq += ["run 1", *wait(150), *press(SLIDE), *press(WHITE[6]), *press(TAP),
                        "run 0", *wait(100), "mark"]
            result[f"track-{operation}-{t+1}"] = seq + ["mode 1", *wait(120), *press(CLEAR), *playback(1300)]
    score = pattern(0, 0, 0, [(1, 0, 0), (4, 0, 0), (7, 0, 0), (12, 0, 0)])
    for k, label in ((ACCENT, "accent"), (SLIDE, "slide")):
        result[f"pitch-review-{label}"] = [
            score, *start(3), *press(PITCH), *chord(TAP, k), "mark", *press(TAP),
            *chord(TAP, k), *press(FUNCTION), "mark", *playback(850)]
    seq = [score, *start(3), *press(PITCH)]
    for mod, pitch in ((DOWN, 2), (UP, 7), (DOWN, 12)):
        seq += chord(mod, pitch)
    result["pitch-review-octaves-back"] = seq + [*press(BACK), *press(3), *press(FUNCTION), "mark", *playback(850)]
    return result


def cases():
    cases = {}
    seeds = library()
    for track in range(7):
        for section in range(2):
            for slot in range(8):
                select = press([ACCENT, SLIDE][section]) + press(WHITE[slot])
                name = f"address-t{track + 1}-{'ab'[section]}{slot + 1}"
                cases[name] = seeds + start(track=track) + select + ["mark"] + playback(560)

    for bpm in (40, 120, 173, 300):
        for triplet in (False, True):
            steps = [(0, 0, 0), (2, 4, 0), (7, 8, 0), (9, 2, 0), (0, 0, 2), (4, 5, 0),
                     (0, 0, 1), (12, 0, 0)]
            slot = pattern(0, 0, 0, steps, triplet)
            duration = (60_000 / bpm) * (8 / (3 if triplet else 4)) + 150
            cases[f"tempo-{bpm}-{'triplet' if triplet else 'straight'}"] = [
                slot, f"bpm {bpm}", *start(), *playback(duration)]
    for octave, mask in (("normal", 0), ("down", 1), ("up", 2), ("both", 3)):
        for end in (4, 13, 16):
            steps = [(i % 13, mask | ((i % 4) << 2), 0) for i in range(end)]
            cases[f"pitches-{octave}-{end}"] = [
                pattern(0, 0, 0, steps), "bpm 180", *start(), *playback((end+2)*84)]

    for width_ms in (0.25, 1, 2, 5):
        seq = [seeds[0], "external 1", *start(), "run 1", *wait(15)]
        for _ in range(24):
            seq.extend(["clock 1", *wait(width_ms), "clock 0", *wait(21-width_ms)])
        cases[f"external-{width_ms:g}ms"] = seq + ["run 0", *wait(80), "mark"]

    for modifier in (DOWN, UP):
        seq = seeds + start() + ["run 1", *wait(175), *chord(modifier, 7), *wait(510),
                                  "mark", *chord(modifier, 0), *wait(350), "run 0",
                                  *wait(120), "mark"]
        cases[f"live-selector-{modifier}"] = seq

    slot = pattern(0,0,0,[(0,0,0),(2,0,0),(7,4,0),(12,0,0)])
    other = pattern(0,0,1,[(3,0,0),(5,0,0),(8,0,0),(10,0,0)])
    for pitch_key in (1,9):
        seq = [slot, other, *start(), "run 1", *wait(90), *chord(PITCH,pitch_key),
               *wait(680), "mark"]
        cases[f"live-transpose-{pitch_key}-reset"] = seq + [
            *chord(PITCH,0), *wait(600), "mark", *press(WHITE[1]), *wait(550),
            "run 0", *wait(100), "mark"]
        if pitch_key == 9:
            cases["live-transpose-cancel-on-pattern-change"] = seq + [
                *press(WHITE[1]), *wait(1050), "run 0", *wait(100), "mark"]

    for track, section, slot in [(0, 0, 0), (2, 1, 5), (4, 0, 3), (6, 1, 7)]:
        def edit():
            return seeds + start(3, track) + press([ACCENT, SLIDE][section]) + press(WHITE[slot])
        prefix = f"write-g{track//2+1}-{'ab'[section]}{slot+1}"
        cases[prefix+"-clear"] = edit() + chord(WHITE[slot], CLEAR) + ["mark"]
        state = edit() + chord(WHITE[slot], CLEAR) + press(PITCH)
        for k in (0, 2, 7, 12):
            state += press(k)
        state += press(FUNCTION) + ["mark"] + press(TIME)
        for k in (DOWN, UP, ACCENT, DOWN, DOWN, UP, DOWN, ACCENT):
            state += press(k)
        state += press(FUNCTION) + ["mark"]
        cases[prefix+"-pitch-time"] = state
        cases[prefix+"-after-power-cycle"] = state + ["reset", *wait(250), "mark", *playback(1000)]
        length = edit() + key(FUNCTION, True)
        for _ in range(5): length += press(DOWN)
        cases[prefix+"-length"] = length + key(FUNCTION, False) + ["mark", *playback(850)]
        cases[prefix+"-triplet"] = edit() + chord(FUNCTION, UP) + ["mark", *playback(850)]
        cases[prefix+"-back-tap"] = edit()+press(PITCH)+press(TAP)+press(7)+press(BACK)+press(TAP)+press(FUNCTION)+["mark"]

    for track in range(7):
        pre = seeds + start(0, track) + press(CLEAR) + ["run 1", *wait(130)]
        for i in (0, 2, 1):
            pre += press([ACCENT, SLIDE][i & 1]) + press(WHITE[i])
            pre += chord(PITCH, 0 if i == 0 else 7)
            if i == 1: pre += press(CLEAR)
            pre += press(TAP) + ["mark"]
        pre += ["run 0", *wait(170), "mark", "mode 1", *wait(90), *press(CLEAR)]
        cases[f"track-{track+1}-write-play-dc"] = pre + playback(1500)
    # Boot with original-format measures in IC5, including transposition, segno and
    # a D.C. at measure 4. Every selected group has its own pitch signature.
    for track in range(7):
        bars = [*seeds, f"ram {0x370+track} 3", f"ram {0x3f0+track} 0",
                f"ram {0x378+track} 1", f"ram {0x3f8+track} 0"]
        for bar, (pat, shift) in enumerate(((0,0), (9,3), (2,7), (15,12))):
            a = (track << 4) + bar
            bars += [f"ram {a} {pat}", f"ram {a+0x80} {shift}"]
        cases[f"track-{track+1}-resident-dc-segno"] = bars+start(1,track)+press(CLEAR)+[
            "run 1", *wait(330), *press(TAP), *wait(1440), "mark", "run 0", *wait(80), "mark"]
    for gap in (0, 0.6, 1.8, 3.6, 9.6):
        seq = [seeds[0], "external 1", *start(), "run 1", *wait(gap)]
        for _ in range(18):
            seq += ["clock 1", *wait(10), "clock 0", *wait(10)]
        cases[f"din-start-gap-{gap:g}ms"] = seq + ["run 0", *wait(60), "mark"]
    cases["pattern-chain"] = seeds + start() + chord(WHITE[1], WHITE[3]) + playback(1600)
    cases["tap-rhythm"] = [seeds[0], *start(3), "run 1", *wait(140), *press(TAP),
                           *wait(290), *press(TAP), *wait(100), *press(TAP), "run 0",
                           *wait(90), "mark", *playback(1250)]
    cases.update(more_cases())
    return cases
