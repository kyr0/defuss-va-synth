#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Compare the C frontend's logical instruction stream to the packed mask ROM."""

import argparse
import copy
import importlib.util
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from pycparser import c_parser

import pack as rompack

HERE = Path(__file__).resolve().parent


def compile_stream(firmware_dir):
    # Capture the compiler's stream before its optimizer and the link-time passes, so the check covers both.
    # This also handles sources whose unpacked physical representation would overflow.
    spec = importlib.util.spec_from_file_location("la303_compiler", firmware_dir / "build.py")
    compiler_module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = compiler_module
    spec.loader.exec_module(compiler_module)
    compiler = compiler_module.Compiler()
    optimize = compiler.e.optimize
    original = []

    def capture():
        original.extend(copy.deepcopy(compiler.e.items))
        optimize()

    compiler.e.optimize = capture
    source = subprocess.check_output(["cc", "-E", "-P", firmware_dir / "controller.c"], text=True)
    image, _, used = compiler.build(c_parser.CParser().parse(source))

    stream = rompack.flatten(original)
    positions = rompack.position(stream)
    records = []
    for node in stream:
        if rompack.numeric(node):
            records.append(f"{node.op} {node.arg or 0} -1")
        else:
            opcode = 0xA8 if node.op.call else 0xA0
            records.append(f"{opcode} 0 {positions[node.op.target]}")
    return "\n".join(records) + "\n", image, used


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--firmware",
        type=Path,
        default=HERE.parent / "firmware",
        help="C source and compiler directory",
    )
    parser.add_argument(
        "--core",
        type=Path,
        default=HERE.parents[2] / "vendor/lemus-tb303",
        help="native board-core source directory",
    )
    parser.add_argument(
        "--binary", type=Path, help="also check that an existing ROM matches the linked bytes"
    )
    args = parser.parse_args()
    records, image, used = compile_stream(args.firmware.resolve())
    if args.binary and args.binary.read_bytes() != image:
        raise SystemExit("linked output differs from the specified firmware binary")
    with tempfile.TemporaryDirectory() as temporary:
        temp = Path(temporary)
        source = temp / "stream.txt"
        binary = temp / "linked.bin"
        source.write_text(records)
        binary.write_bytes(image)
        executable = temp / "check"
        subprocess.run(
            [
                "c++",
                "-std=c++17",
                "-O2",
                "-I",
                args.core,
                HERE / "check.cpp",
                args.core / "ucom43.cpp",
                "-o",
                executable,
            ],
            check=True,
        )
        report = subprocess.run([executable, source, binary], check=True, capture_output=True, text=True).stdout
    print(report, end="")
    # The seeded inputs must keep reaching most of the program, or matching transactions would prove little.
    # VERIFIED: the shipped ROM reaches 1,871 of 1,998 entries.
    hit, total = map(int, re.search(r"(\d+)/(\d+) original instruction entries exercised", report).groups())
    if hit < 0.9 * total:
        raise SystemExit(f"only {hit}/{total} instruction entries exercised; extend the seeded inputs in check.cpp")
    print(f"{used} executable bytes in the 2000-byte mask")


if __name__ == "__main__":
    main()
