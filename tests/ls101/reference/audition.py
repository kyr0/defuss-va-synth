"""Export A/B pairs from the matched Lemus/LS-101 musical patch recordings."""

import argparse
import wave
from pathlib import Path

import numpy as np

from cases import suite


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "run", type=Path, help="comparison directory with lemus/ and defuss/ PCM"
    )
    parser.add_argument("wav", type=Path)
    args = parser.parse_args()
    cases = [case for case in suite() if case["group"] == "Musical patches"]
    rate = cases[0]["rate"]
    clips = []
    for case in cases:
        if case["rate"] != rate:
            raise ValueError("audition requires a common sample rate")
        for engine in ("lemus", "defuss"):
            raw = args.run / engine / (case["id"] + ".f32")
            samples = np.fromfile(raw, dtype="<f4").astype(np.float64)
            if len(samples) != case["length"] or not np.isfinite(samples).all():
                raise ValueError(f"invalid render {raw}")
            rms = np.sqrt(np.mean(samples * samples))
            if rms == 0:
                raise ValueError(f"silent render {raw}")
            clips.append(samples / rms)
            clips.append(np.zeros(round(rate * (0.28 if engine == "lemus" else 0.65))))
    audio = np.concatenate(clips[:-1])
    pcm = np.rint(audio * (0.95 * 32767 / np.max(np.abs(audio)))).astype("<i2")
    with wave.open(str(args.wav), "wb") as output:
        output.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        output.writeframes(pcm.tobytes())
    print(
        f"{len(cases)} RMS-matched pairs, Lemus first, LS-101 second, {len(pcm) / rate:.2f} s"
    )


if __name__ == "__main__":
    main()
