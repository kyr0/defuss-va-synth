"""Public matrix gestures. Each snapshot follows a named dwell time on the same board model."""


def cases():
    cases = {}

    def add(name, actions, boot=True):
        lines = ["new"] + (["boot", "ms 30"] if boot else [])
        for action in actions:
            lines += (
                [action, "ms 22", "snap"] if isinstance(action, str) else list(action)
            )
        cases[name] = lines

    def key(k):
        return [f"key {k} 1", f"key {k} 0"]

    def press(b):
        return [f"button {b} 1", f"button {b} 0"]

    def edges(n):
        return ["clock " + str(v) for _ in range(n) for v in (1, 0)]

    add("power-idle", ["ms 40"])
    for trig in range(3):
        add(
            f"keyboard/individual-{trig}",
            [f"trigger {trig}"] + [a for k in range(32) for a in key(k)],
        )
        for chord in [(3, 17, 25), (25, 3, 17), (17, 25, 3), (8, 9, 10), (0, 15, 31)]:
            add(
                "priority/" + str(trig) + "-" + "-".join(map(str, chord)),
                [f"trigger {trig}"]
                + [f"key {k} 1" for k in chord]
                + [f"key {k} 0" for k in reversed(chord)],
            )
    for reg in range(3):
        add(
            f"footage/register-{reg}",
            [f"register {reg}"]
            + [a for rg in range(4) for a in [f"range {rg}", *key(0), *key(31)]],
        )
    for k in range(32):
        add(
            f"key-transpose/{k}",
            [*key(7), "button 6 1", *key(k), "button 6 0", *key(7)],
        )
    for trig in range(3):
        add(
            f"hold/panel-{trig}",
            [f"trigger {trig}", *press(5), *key(7), *key(10), *press(5)],
        )
        add(
            f"hold/pedal-{trig}",
            [f"trigger {trig}", "key 5 1", "pedal 1", "key 5 0", *key(24), "pedal 0"],
        )
    for b in (2, 3, 4):
        for latched in (0, 1):
            a = press(b) + ["key 7 1", "key 11 1", "key 14 1"] + edges(7)
            if latched:
                a += press(5)
            a += ["key 14 0", "key 11 0", "key 7 0"] + edges(4)
            if latched:
                a += (
                    ["key 8 1", "key 12 1", "key 8 0", "key 12 0"] + edges(4) + press(5)
                )
            add(f"arpeggio/{b}-latch-{latched}", a)
    for count in (1, 4, 99, 100, 101):
        a = press(0) + [v for k in range(count) for v in key((k * 7) % 32)]
        if count < 100:
            a += press(0)
        a += press(1) + edges(min(12, count + 2)) + press(1)
        add(f"sequence/length-{count}", a)
    for trig in range(3):
        a = [
            f"trigger {trig}",
            *press(0),
            *key(7),
            "button 5 1",
            *key(7),
            *key(11),
            "button 5 0",
            *press(6),
            *key(14),
            *press(0),
        ]
        add(f"sequence/tie-slur-rest-{trig}", a + press(1) + edges(9))
    add(
        "sequence/load-edits-suffix",
        press(0)
        + sum((key(k) for k in (3, 7, 10, 15)), [])
        + press(0)
        + press(1)
        + edges(1)
        + press(0)
        + key(19)
        + press(0)
        + press(1)
        + edges(6),
    )
    add(
        "sequence/hold-pedal",
        press(0)
        + key(8)
        + press(6)
        + key(2)
        + press(0)
        + press(1)
        + ["pedal 1"]
        + edges(4)
        + ["pedal 0"]
        + edges(2),
    )
    add(
        "sequence/reset-persistence",
        press(0) + key(2) + key(8) + press(0) + ["boot", "ms 30"] + press(1) + edges(3),
    )
    add("sequence/empty", press(1) + edges(2))
    add(
        "service/calibration",
        [
            ("button 0 1", "button 6 1", "boot", "ms 30", "snap"),
            "button 0 0",
            "button 6 0",
        ]
        + sum((press(b) for b in (0, 1, 2, 3, 4, 5)), [])
        + key(13),
        False,
    )
    add("clock/random-period", edges(262))
    for k in (0, 7, 15, 25, 31):
        add(
            f"debounce/{k}",
            [
                (
                    f"key {k} 1",
                    "ms 1",
                    "snap",
                    "ms 1",
                    "snap",
                    "ms 2",
                    "snap",
                    "ms 6",
                    "snap",
                ),
                (
                    f"key {k} 0",
                    "ms 1",
                    "snap",
                    "ms 2",
                    "snap",
                    "ms 2",
                    "snap",
                    "ms 6",
                    "snap",
                ),
            ],
        )
    return cases
