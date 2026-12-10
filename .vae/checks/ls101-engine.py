"""Bind the released LS-101 ROM and engine to their evidence.

The ROM must be the image the pin/RAM comparison against the original ran (evidence/ls101-controller.json). The engine's
sound is bound by PCM: evidence/ls101-pcm.json holds the qualified module's render of every scored case of the audio
comparison, and tests/ls101/pcm.test.ts requires the current engine to match each one.
"""

import json
from hashlib import sha256
from pathlib import Path

root = Path(__file__).resolve().parents[2]


def load(name):
    return json.loads((root / "evidence" / name).read_text())


engine = load("ls101-engine.json")
for name, expected in engine["sha256"].items():
    if sha256((root / name).read_bytes()).hexdigest() != expected:
        raise SystemExit(
            f"{name} changed: rebuild (make ls101-engine), run bun test tests/ls101 and update evidence/ls101-engine.json"
        )

board = load("ls101-controller.json")
for mode in ("scans", "latch", "wall"):
    result = board[mode]
    if result["replacementSha256"] != engine["sha256"]["firmware/ls101.bin"]:
        raise SystemExit("firmware/ls101.bin is not the ROM the controller comparison ran: rerun make ls101-oracle")
    if result["fieldsPerObservation"] != 125 or not result["observations"]:
        raise SystemExit("Incomplete pin or RAM comparison")
    if mode != "wall" and result["differences"]:
        raise SystemExit("Controller latch contract failed")

sound = load("ls101-lemus-audio.json")
pcm = load("ls101-pcm.json")
if (
    sound["referenceController"] != "original 80C49"
    or len({row["id"] for row in sound["rows"]}) != 285
    or pcm["qualifiedWasmSha256"] != sound["wasmSha256"]
    or engine["qualifiedWasmSha256"] != sound["wasmSha256"]
    or pcm["scoresSha256"] != sound["scoresSha256"]
    or set(pcm["cases"]) != {row["id"] for row in sound["rows"]}
):
    raise SystemExit("The PCM evidence must come from the module and scores the audio comparison qualified")
