"""Generate physical panel positions and timed MIDI scores for both engines."""

from math import ceil

RATE = 48000
ON = 0.1
PATCH = dict(
    lfoRate=64,
    lfoWave=0,
    range=1,
    vcoMod=0,
    width=0,
    pwm=1,
    pulse=0,
    saw=127,
    sub=0,
    noise=0,
    subMode=0,
    cutoff=127,
    resonance=0,
    vcfEnv=0,
    vcfMod=0,
    keyFollow=0,
    vcaMode=1,
    trigger=0,
    attack=0,
    decay=0,
    sustain=127,
    release=0,
    tune=64,
    octave=1,
    porta=1,
    portaTime=0,
    bendVco=127,
    bendVcf=0,
    leverMod=0,
    volume=95,
)


def note(n=69, on=True):
    return [144 if on else 128, n, 100 if on else 0]


def suite():
    cases = []

    def add(
        name,
        group,
        metric,
        patch=None,
        key=69,
        hold=0.9,
        tail=0.18,
        rate=RATE,
        extra=(),
        **options,
    ):
        off = ON + hold
        events = sorted(
            [(ON, note(key)), *extra, (off, note(key, False))], key=lambda e: e[0]
        )
        cases.append(
            dict(
                id=name,
                group=group,
                metric=metric,
                patch=PATCH | (patch or {}),
                note=key,
                rate=rate,
                off=round(rate * off),
                length=ceil((off + tail) * rate),
                events=[[round(t * rate), m] for t, m in events],
                **options,
            )
        )

    for src, edit in [
        ("saw", {}),
        ("square", dict(saw=0, pulse=127)),
        ("sub1", dict(saw=0, sub=127)),
        ("sub2", dict(saw=0, sub=127, subMode=1)),
        ("subpulse", dict(saw=0, sub=127, subMode=2)),
    ]:
        for key in [53, 60, 69, 76, 84]:
            div = 2 if src == "sub1" else 4 if src.startswith("sub") else 1
            add(
                f"osc-{src}-{key}",
                "Oscillator",
                "oscillator",
                edit,
                key,
                div=div,
                wave=src,
            )
    for rg in [0, 2, 3]:
        add(
            f"range-{rg}",
            "Pitch and performance",
            "pitch",
            dict(range=rg),
            shift=(rg - 1) * 12,
        )
    for sr in [44100, 96000]:
        add(f"rate-{sr}", "Pitch and performance", "pitch", rate=sr)
    for v in [0, 32, 96, 127]:
        add(f"tune-{v}", "Pitch and performance", "pitch", dict(tune=v))
    for v in [0, 32, 64, 96, 127]:
        add(
            f"bend-{v}",
            "Pitch and performance",
            "pitch",
            dict(bendVco=v),
            extra=[(0.28, [224, 127, 127])],
            shift=12 * v / 127,
        )
    for v in [0, 16, 32, 48, 64, 80, 96, 112, 120, 127]:
        add(f"pwm-manual-{v}", "Pulse width", "duty", dict(saw=0, pulse=127, width=v))
    for src in ["saw", "pulse", "sub", "noise", "volume"]:
        for v in [16, 32, 64, 96, 127]:
            p = dict(saw=0) if src not in ("saw", "volume") else {}
            p[src] = v
            add(f"mix-{src}-{v}", "Mixer", "level", p, key=53)
    for key in [53, 69, 84]:
        add(
            f"noise-colour-{key}",
            "Noise",
            "colour",
            dict(saw=0, noise=127),
            key,
            hold=2,
        )
    for cut in [38, 51, 64, 76, 89, 102, 114]:
        for res in [0, 64, 102]:
            add(
                f"filter-{cut}-{res}",
                "Filter response",
                "spectrum",
                dict(cutoff=cut, resonance=res, range=0),
                key=53,
                div=2,
            )
    for cut in [32, 48, 64, 80, 96, 112, 127]:
        add(
            f"selfosc-{cut}",
            "Filter self-oscillation",
            "resonant_pitch",
            dict(saw=0, cutoff=cut, resonance=127),
            hold=4,
        )
    for q in [64, 80, 90, 96, 100, 104, 108, 112, 116, 120, 127]:
        add(
            f"resonance-onset-{q}",
            "Resonance onset",
            "oscillates",
            dict(saw=0, cutoff=76, resonance=q),
            hold=3,
        )
    for key in [53, 60, 69, 76, 84]:
        for depth in [0, 64, 127]:
            add(
                f"tracking-{key}-{depth}",
                "Filter tracking",
                "resonant_pitch",
                dict(saw=0, cutoff=60, resonance=127, keyFollow=depth),
                key,
                hold=3,
            )
    for depth in [0, 16, 32, 48, 64, 80, 96, 112, 127]:
        add(
            f"vcf-env-{depth}",
            "Filter envelope",
            "env_depth",
            dict(saw=0, cutoff=44, resonance=127, vcfEnv=depth),
            hold=3.5,
        )
    for param in ["attack", "decay", "release", "sustain"]:
        for v in [0, 16, 32, 48, 64, 80, 96, 112, 127]:
            change = dict(vcaMode=0)
            if param == "decay":
                change["sustain"] = 0
            change[param] = v
            hold = 6 if param in ("attack", "decay") else 1
            add(
                f"env-{param}-{v}",
                "ADSR " + param,
                param,
                change,
                key=81,
                hold=hold,
                tail=8 if param == "release" else 0.2,
            )
    for v in [24, 40, 56, 72, 88, 104, 120, 127]:
        add(
            f"lfo-rate-{v}",
            "LFO rate",
            "lfo_rate",
            dict(lfoRate=v, vcoMod=24),
            hold=15 if v < 45 else 6,
        )
    for wave in [0, 1]:
        for v in [13, 26, 51, 76, 102]:
            add(
                f"lfo-depth-{wave}-{v}",
                "LFO pitch depth",
                "mod_depth",
                dict(lfoRate=75, lfoWave=wave, vcoMod=v),
                hold=4,
            )
    for mode in [0, 2]:
        for depth in [32, 64, 96]:
            add(
                f"pwm-route-{mode}-{depth}",
                "PWM routing",
                "pwm_span",
                dict(
                    saw=0,
                    pulse=127,
                    width=depth,
                    pwm=mode,
                    lfoRate=76,
                    attack=78,
                    decay=65,
                    sustain=32,
                ),
                key=81,
                hold=3.5,
            )
    for depth in [32, 64, 96]:
        add(
            f"lfo-filter-{depth}",
            "LFO filter depth",
            "cutoff_span",
            dict(saw=0, cutoff=83, resonance=127, vcfMod=depth, lfoRate=64),
            hold=6,
        )
    for mode in [0, 1, 2]:
        for v in [0, 32, 64, 96, 127]:
            add(
                f"glide-{mode}-{v}",
                "Portamento",
                "glide",
                dict(porta=mode, portaTime=v),
                extra=[(0.65, note(81))],
                hold=3.8,
                tail=0.15,
            )
    for trigger in [0, 1, 2]:
        # Interleaved lower/higher held keys expose last-note vs low-note priority.
        add(
            f"priority-{trigger}",
            "Keyboard priority",
            "priority",
            dict(trigger=trigger),
            extra=[
                (0.3, note(60)),
                (0.5, note(76)),
                (0.7, note(76, False)),
                (0.9, note(60, False)),
            ],
            hold=1.2,
        )
    for wave in ["rubber", "reed", "sweep", "pluck"]:
        patch = {
            "rubber": dict(
                range=0,
                saw=112,
                sub=92,
                cutoff=46,
                resonance=84,
                vcfEnv=81,
                decay=74,
                sustain=27,
                release=36,
            ),
            "reed": dict(
                pulse=127,
                saw=0,
                pwm=2,
                width=95,
                lfoRate=48,
                cutoff=93,
                vcfEnv=14,
                attack=48,
                release=67,
            ),
            "sweep": dict(
                saw=0,
                noise=127,
                cutoff=60,
                resonance=90,
                vcfEnv=72,
                attack=87,
                release=87,
            ),
            "pluck": dict(
                sub=30, cutoff=48, resonance=91, vcfEnv=93, decay=72, sustain=0
            ),
        }[wave]
        add(
            f"patch-{wave}",
            "Musical patches",
            "patch",
            patch | dict(vcaMode=0),
            key=60,
            extra=[
                (0.44, note(60, False)),
                (0.55, note(67)),
                (0.83, note(67, False)),
                (0.95, note(72)),
                (1.39, note(72, False)),
                (1.48, note(60)),
            ],
            hold=1.9,
            tail=0.6,
        )
    names = [c["id"] for c in cases]
    assert len(names) == len(set(names))
    return cases


def with_holdouts():
    """Fixed off-grid positions: created after fitting, before their first reference render."""
    from copy import deepcopy

    original = suite()
    indexed = {s["id"]: s for s in original}
    holdouts = []

    def add(source, key, value):
        c = deepcopy(indexed[source])
        c["id"] = f"holdout-{key}-{value}"
        c["group"] = "Holdout / " + c["group"]
        c["patch"][key] = value
        holdouts.append(c)

    for knob in ("attack", "decay", "release", "sustain"):
        for pos in (9, 27, 43, 70, 91, 119):
            add(f"env-{knob}-64", knob, pos)
    for key, source in [
        ("width", "pwm-manual-64"),
        ("cutoff", "selfosc-64"),
        ("noise", "mix-noise-64"),
        ("pulse", "mix-pulse-64"),
        ("sub", "mix-sub-64"),
        ("vcfEnv", "vcf-env-64"),
        ("portaTime", "glide-2-64"),
        ("lfoRate", "lfo-rate-40"),
    ]:
        for pos in (31, 59, 83, 109):
            add(source, key, pos)
    for i, source in enumerate(
        ("patch-rubber", "patch-reed", "patch-sweep", "patch-pluck")
    ):
        c = deepcopy(indexed[source])
        c["id"] = "holdout-" + source
        c["group"] = "Holdout / Musical patches"
        c["patch"].update(
            cutoff=54 + 5 * i,
            resonance=74 + 3 * i,
            attack=19 + 8 * i,
            decay=52 + 7 * i,
            release=41 + 4 * i,
        )
        holdouts.append(c)
    return original + holdouts
