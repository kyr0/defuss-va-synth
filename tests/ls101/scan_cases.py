"""Scan-relative stimuli. Sampling every latch records one-frame retriggers and clock reset pulses."""

import random


def programs():
    result = {}

    def add(name, gestures):
        steps = ["new", "boot", "ms 28", "boundary"]
        for gesture in gestures:
            steps += (list(gesture) if isinstance(gesture, tuple) else [gesture]) + [
                "boundary",
                "snap",
            ] * 6
        result[name] = steps

    for mode in range(3):
        for k in (0, 7, 8, 15, 16, 23, 24, 31):
            add(f"onsets/{mode}/{k}", [f"trigger {mode}", f"key {k} 1", f"key {k} 0"])
        add(
            f"priority/{mode}",
            [
                f"trigger {mode}",
                ("key 7 1", "key 13 1"),
                "key 22 1",
                "key 13 0",
                "key 22 0",
                "key 7 0",
            ],
        )
    for b in (2, 3, 4):
        add(
            f"arpeggio/{b}",
            [f"button {b} 1", f"button {b} 0", "key 5 1", "key 16 1", "key 31 1"]
            + ["clock " + str(v) for _ in range(7) for v in (1, 0)]
            + [
                "button 5 1",
                "button 5 0",
                "key 5 0",
                "key 16 0",
                "key 31 0",
                "clock 1",
                "clock 0",
                "key 2 1",
            ],
        )
    add(
        "sequencer/legato-rest",
        [
            "button 0 1",
            "button 0 0",
            "key 7 1",
            "key 7 0",
            "button 5 1",
            "key 14 1",
            "key 14 0",
            "button 5 0",
            "button 6 1",
            "button 6 0",
            "button 0 1",
            "button 0 0",
            "button 1 1",
            "button 1 0",
        ]
        + ["clock " + str(v) for _ in range(7) for v in (1, 0)],
    )
    # Nonzero backing RAM exercises length/end-marker handling, live edits and power-on retention.
    add(
        "sequencer/battery",
        [
            ("write 28 147", "write 29 82", "write 30 220", "boot"),
            "button 1 1",
            "button 1 0",
            "clock 1",
            "clock 0",
            "clock 1",
            "clock 0",
            "clock 1",
            "clock 0",
            "clock 1",
        ],
    )
    add(
        "pedal/gated",
        ["key 11 1", "pedal 1", "key 11 0", "pedal 0", "key 11 1", "key 11 0"],
    )
    add(
        "transpose/range",
        [
            ("button 6 1", "key 29 1"),
            "key 29 0",
            "button 6 0",
            "range 3",
            "register 0",
            "key 0 1",
            "key 0 0",
        ],
    )
    # Held chords across mode changes exercise transitions that isolated controls cannot cover.
    for seed in (233, 1081, 708, 480):
        rng = random.Random(seed)
        actions = ["new", "boot", "ms 28", "boundary"]
        held = set()
        clock = 0
        for _ in range(120):
            control = rng.choices(
                ["key", "button", "clock", "register", "pedal", "range", "trigger"],
                weights=[38, 18, 32, 2, 4, 3, 3],
            )[0]
            if control == "key":
                down = rng.random() < 0.60 or not held
                k = rng.randrange(32) if down else rng.choice(sorted(held))
                if down:
                    held.add(k)
                else:
                    held.discard(k)
                event = [f"key {k} {int(down)}"]
            elif control == "button":
                b = rng.randrange(7)
                event = [f"button {b} 1", f"button {b} 0"]
            elif control == "clock":
                clock ^= 1
                event = [f"clock {clock}"]
            else:
                limit = {"pedal": 2, "range": 4, "trigger": 3, "register": 3}[control]
                event = [f"{control} {rng.randrange(limit)}"]
            for e in event:
                actions += [e] + ["boundary"] * 6 + ["snap"]
        result[f"mixed/{seed}"] = actions
    return result
