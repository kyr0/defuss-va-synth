"""Build the LS-101 engine: the voice, the MCS-48 CPU and its board, linked with firmware/ls101.bin into a freestanding
WebAssembly module, with clang and wasm-ld and without an SDK or libc.

VERIFIED: clang 23 of the repository's emsdk (tmp/emsdk) and the official clang 19.1.7 build both give modules that render
the 285 scored cases of tests/ls101/reference bit for bit like the module the audio comparison qualified
(evidence/ls101-engine.json); the default is the emsdk clang, so one pinned toolchain builds every engine.
"""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--clang", default=str(root / "tmp/emsdk/upstream/bin/clang"))
parser.add_argument("--output", type=Path)
args = parser.parse_args()
args.output = args.output or root / "engines/ls101_engine.wasm"
panel = json.loads((root / "src/ls101/panel.json").read_text())
commands = json.loads((root / "src/ls101/commands.json").read_text())
assert len(set(commands.values())) == len(commands)
assert len({p["cc"] for p in panel.values()}) == len(panel)
with tempfile.TemporaryDirectory() as work:
    defaults = []
    sizes = []
    names = []
    for key, p in panel.items():
        cc, value, options = p["cc"], p["initial"], p["choices"]
        names.append(f"P_{key} = {cc}")
        defaults.append(f"[{cc}] = {value}")
        sizes.append(f"[{cc}] = {len(options)}")
    header = (
        "enum { "
        + ", ".join(names)
        + " };\nstatic const unsigned char initial[128] = {"
        + ", ".join(defaults)
        + "};\nstatic const unsigned char choices[128] = {"
        + ", ".join(sizes)
        + "};\n"
    )
    header += (
        "enum { "
        + ", ".join(f"CMD_{key} = {op}" for key, op in commands.items())
        + " };\n"
    )
    Path(work, "panel.h").write_text(header)
    flags = [
        args.clang,
        "--target=wasm32",
        "-O3",
        "-Wall",
        "-Wextra",
        "-Werror",
        "-ffreestanding",
        "-fno-builtin",
        "-nostdlib",
        "-I",
        work,
    ]
    objects = [Path(work, "voice.o")]
    subprocess.run(
        flags + ["-std=c11", "-c", root / "native/ls101/voice.c", "-o", objects[0]],
        check=True,
    )
    # The unmodified BSD CPU only uses fixed-width integers and byte copies from the C++ library.
    Path(work, "cstdint").write_text(
        "typedef __UINT8_TYPE__ uint8_t; typedef __UINT16_TYPE__ uint16_t; "
        "typedef __INT32_TYPE__ int32_t; typedef __UINT32_TYPE__ uint32_t; typedef __UINT64_TYPE__ uint64_t;"
    )
    Path(work, "cstring").write_text(
        'extern "C" void *memset(void *,int,__SIZE_TYPE__);'
        'extern "C" void *memcpy(void *,const void *,__SIZE_TYPE__);'
        "namespace std {using ::memset; using ::memcpy;}"
    )
    image = (root / "firmware/ls101.bin").read_bytes()
    if len(image) != 2048:
        raise ValueError("Expected 2048-byte Libertas firmware")
    Path(work, "ls101-image.h").write_text(
        "static const unsigned char ls101Image[2048]={"
        + ",".join(map(str, image))
        + "};"
    )
    for path in ["vendor/mcs48/mcs48.cpp", "native/ls101/board.cpp"]:
        obj = Path(work, Path(path).stem + ".o")
        subprocess.run(
            flags
            + [
                "-I",
                root / "vendor/mcs48",
                "-std=c++17",
                "-nostdinc++",
                "-fno-rtti",
                "-fno-exceptions",
                "-fno-c++-static-destructors",
                "-fno-threadsafe-statics",
                "-fno-sized-deallocation",
                "-c",
                root / path,
                "-o",
                obj,
            ],
            check=True,
        )
        objects.append(obj)
    subprocess.run(
        flags
        + objects
        + [
            "-Wl,--no-entry",
            "-Wl,--export-memory",
            "-Wl,--strip-all",
            "-Wl,--initial-memory=131072",
            "-Wl,--max-memory=131072",
            "-o",
            args.output,
        ],
        check=True,
    )
