"""Reproduce the LT-8000 desktop-JIT discrepancy, changing one native factor at a time."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

import numpy as np


ROOT = Path(__file__).resolve().parents[2]
TRACE = ROOT / "tests/oracle/jp8000.tsv"
FRAMES = 573300


def replace_once(contents, old, new):
    if contents.count(old) != 1:
        raise ValueError(f"Incorrect source version for anchor {old!r}")
    return contents.replace(old, new)


def instrument(original, source):
    board_path = Path("source/ronaldo/je8086/jeLib/je8086devices.h")
    board = (original / board_path).read_text()
    start = board.index("#ifdef __EMSCRIPTEN__")
    end = board.index("#endif", start) + len("#endif")
    # Optional desktop optimizer per chip, C++ interpreter for all others.
    selection = """
                    static const int mask = std::atoi(std::getenv("VA_ORACLE_MASK"));
                    static const int cycles = std::atoi(std::getenv("VA_ORACLE_CYCLES"));
                    static const bool grouped = std::getenv("VA_ORACLE_GROUPED") != nullptr;
                    auto run = [](auto& chip, int number) {
                        if (mask & (1 << number)) {
                            chip.opt.genProgramIfDirty();
                            chip.opt.callOptimized(&chip);
                        } else if (grouped) {
                            chip.diagnosticGrouped(cycles);
                        } else {
                            for (int j = 0; j < cycles; ++j) chip.step_cores();
                        }
                    };
                    run(asic0, 0);
                    run(asic1, 1);
                    run(asic2, 2);
                    run(asic3, 3);
"""
    (source / board_path).write_text("#include <cstdlib>\n" + board[:start] + selection + board[end:])

    esp_path = Path("source/ronaldo/esp/esp.hpp")
    esp = (original / esp_path).read_text()
    esp = replace_once(esp, "inline static int crunch(int x) {", """inline static int crunch(int x) {
        static const bool raw = std::getenv("VA_ORACLE_RAW_ERAM") != nullptr;
        if (raw) return x;""")
    esp = replace_once(esp, "void step_cores() {", """void diagnosticGrouped(int cycles) {
        for (int j = 0; j < cycles; ++j) core0.step();
        for (int j = 0; j < cycles; ++j) { core1.steperam(); core1.step(); }
    }
    void step_cores() {""")
    (source / esp_path).write_text("#include <cstdlib>\n" + esp)

    optimizer_path = Path("source/ronaldo/esp/esp_opt.hpp")
    optimizer = (original / optimizer_path).read_text()
    optimizer = replace_once(optimizer, "m_programDirty = 3;",
                             'm_programDirty = std::getenv("VA_ORACLE_IMMEDIATE") ? 1 : 3;')
    (source / optimizer_path).write_text(optimizer)


def compare(left, right):
    delta = np.abs(left - right)
    first = np.flatnonzero(np.max(delta, axis=1))
    return {"first_differing_frame": int(first[0]) if first.size else None,
            "max_abs": float(delta.max()), "rms": float(np.sqrt(np.mean(delta ** 2)))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("firmware", type=Path)
    parser.add_argument("work", type=Path, help="empty private working directory")
    parser.add_argument("--jobs", type=int, default=2)
    parser.add_argument("--json", type=Path, help="output numerical report")
    args = parser.parse_args()
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    if any(work.iterdir()):
        parser.error("Choose an empty private work directory for the ablation build")
    build = work / "build"
    run = work / "run"
    run.mkdir()
    with (work / "build.log").open("wb") as build_log:
        subprocess.run([sys.executable, ROOT / "native/oracle/build.py", args.source.resolve(), build,
                        "--target", "jp", "--jobs", str(args.jobs)],
                       stdout=build_log, stderr=subprocess.STDOUT, check=True)

        def capture(name, settings):
            output = work / (name + ".f32le")
            env = {k: v for k, v in os.environ.items() if not k.startswith("VA_ORACLE_")}
            env.update({"VA_ORACLE_" + key: str(value) for key, value in settings.items()})
            with (work / (name + ".log")).open("wb") as log:
                subprocess.run([build / "obj/oracle-jp", args.firmware.resolve(), TRACE, str(FRAMES), output],
                               cwd=run, env=env, stdout=log, stderr=subprocess.STDOUT, check=True, timeout=600)
            pcm = np.fromfile(output, dtype="<f4").astype(np.float64)
            if pcm.size != FRAMES * 2 or not np.isfinite(pcm).all():
                raise ValueError("Invalid PCM")
            with output.open("rb") as stream:
                return pcm.reshape(-1, 2), hashlib.file_digest(stream, "sha256").hexdigest()

        original, _ = capture("original", {})
        instrument(args.source.resolve(), build / "source")
        subprocess.run(["cmake", "--build", build / "obj", "--target", "oracle-jp", "-j", str(args.jobs)],
                       stdout=build_log, stderr=subprocess.STDOUT, check=True)

    variants = {
        "stock_x64": {"MASK": 15}, "interpreter": {"MASK": 0},
        "x64_asic0": {"MASK": 1}, "x64_asic1": {"MASK": 2},
        "x64_asic2": {"MASK": 4}, "x64_asic3": {"MASK": 8},
        "interpreter_768_cycles": {"MASK": 0, "CYCLES": 768},
        "interpreter_grouped_768": {"MASK": 0, "CYCLES": 768, "GROUPED": 1},
        "x64_immediate_activation": {"MASK": 15, "IMMEDIATE": 1},
        "interpreter_raw_eram": {"MASK": 0, "RAW_ERAM": 1},
    }
    captures = {name: capture(name, {"CYCLES": 384, **settings}) for name, settings in variants.items()}
    interp = captures["interpreter"][0]
    with args.firmware.open("rb") as firmware:
        firmware_hash = hashlib.file_digest(firmware, "sha256").hexdigest()
    results = {
        "frames": FRAMES, "sample_rate_hz": 88200, "firmware_sha256": firmware_hash,
        "captures": {name: {"sha256": digest, "vs_original": compare(pcm, original),
                            "vs_interpreter": compare(pcm, interp)}
                     for name, (pcm, digest) in captures.items()},
        "checks": {
            "instrumentation_preserves_stock_pcm": np.array_equal(captures["stock_x64"][0], original),
            "768_cycles_unchanged": np.array_equal(captures["interpreter_768_cycles"][0], interp),
            "grouping_unchanged": np.array_equal(captures["interpreter_grouped_768"][0], interp),
            "immediate_activation_and_raw_eram_paths_agree": np.array_equal(
                captures["x64_immediate_activation"][0], captures["interpreter_raw_eram"][0]),
        },
    }
    encoded = json.dumps(results, indent=2) + "\n"
    if args.json:
        args.json.write_text(encoded)
    print(encoded, end="")
    return 0 if all(results["checks"].values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
