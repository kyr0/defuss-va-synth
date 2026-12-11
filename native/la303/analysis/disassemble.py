#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Disassemble a local NEC uCOM-43 image. The original vendor image gets a behavioral overlay."""

import argparse
import hashlib
import json
import zipfile
from dataclasses import dataclass
from pathlib import Path


SIZE = 0x800
ORIGINAL_SHA1 = "7a4236b2bc9a5cd4c80c63ca1a193e03becfcb4c"
HERE = Path(__file__).resolve().parent

# NEC mnemonic repertoire. Parenthesised memory/register bit operations in the
# CPU manual have 2-bit immediates encoded in the low end of the opcode.
SINGLES = {
    0x00: "NOP", 0x01: "DI", 0x02: "S", 0x03: "TIT", 0x04: "TC", 0x05: "TTM",
    0x06: "DAA", 0x07: "TAL", 0x08: "AD", 0x09: "ADS", 0x0A: "DAS", 0x0B: "CLC",
    0x0C: "CM", 0x0D: "INC", 0x0E: "OP", 0x0F: "DEC", 0x10: "CMA", 0x11: "CIA",
    0x12: "TLA", 0x13: "DED", 0x14: "STM", 0x15: "LDI", 0x16: "CLI", 0x17: "CI",
    0x18: "EXL", 0x19: "ADC", 0x1A: "XC", 0x1B: "STC", 0x1D: "INM",
    0x1E: "OCD", 0x1F: "DEM", 0x30: "RAR", 0x31: "EI", 0x32: "IP", 0x33: "IND",
    0x40: "IA", 0x41: "JPA", 0x42: "TAZ", 0x43: "TAW", 0x44: "OE",
    0x46: "TLY", 0x47: "THX", 0x48: "RT", 0x49: "RTS", 0x4A: "XAZ",
    0x4B: "XAW", 0x4C: "XLS", 0x4D: "XHR", 0x4E: "XLY", 0x4F: "XHX",
}
GROUPS = {
    0x20: "FBF", 0x24: "TAB", 0x28: "XM", 0x2C: "XMD", 0x34: "CMB", 0x38: "LM",
    0x3C: "XMI", 0x50: "TPB", 0x54: "TPA", 0x58: "TMB", 0x5C: "FBT",
    0x60: "RPB", 0x64: "REB", 0x68: "RMB", 0x6C: "RFB", 0x70: "SPB",
    0x74: "SEB", 0x78: "SMB", 0x7C: "SFB",
}
ALIASES = {"XM": "X", "XMD": "XD", "XMI": "XI", "LM": "L"}
SKIPS = set("TIT TC TTM AD ADS CM INC DEC DED CLI CI INM DEM FBF TAB XD XMD IND CMB XI XMI TPB TPA TMB FBT".split())

DOUBLE_CYCLE = set(
    "IA JPA TAZ TAW OE TLY THX RT RTS XAZ XAW XLS XHR XLY XHX FBF FBT REB RFB SEB SFB".split()
)


@dataclass(frozen=True)
class Instruction:
    pc: int
    raw: bytes
    name: str
    operand: int | None
    following: int

    def cycles(self, skipped=False):
        if skipped:
            return len(self.raw)
        return len(self.raw) + int(self.name in DOUBLE_CYCLE)

    def display(self):
        if self.operand is None:
            return self.name
        if self.name in {"JMP", "CAL", "JCP", "CZP"}:
            return f"{self.name} ${self.operand:03X}"
        if len(self.raw) == 2 or self.name == "ILL":
            return f"{self.name} ${self.operand:02X}"
        return f"{self.name} {self.operand}"


def advance(pc, count=1):
    """The program counter increments its low byte only, even when fetching an operand."""
    return (pc & 0x700) | ((pc + count) & 0xFF)


def decode(rom, pc):
    op = rom[pc]
    size = 2 if op in (0x14, 0x15, 0x16, 0x17, 0x1E) or 0xA0 <= op < 0xB0 else 1
    raw = bytes(rom[advance(pc, i)] for i in range(size))
    nxt = advance(pc, size)
    operand = None
    if op in SINGLES:
        name = SINGLES[op]
        if size == 2:
            mask = 15 if op in (0x16, 0x17) else 63 if op == 0x14 else 255
            operand = raw[1] & mask
    elif op < 0x80:
        name = GROUPS.get(op & 0xFC, "ILL")
        operand = op if name == "ILL" else op & 3
        if operand == 0 and name in ALIASES:
            name, operand = ALIASES[name], None
    elif op < 0x90:
        name, operand = "LDZ", op & 15
    elif op < 0xA0:
        name, operand = ("CLA", None) if op == 0x90 else ("LI", op & 15)
    elif op < 0xB0:
        name = "CAL" if op & 8 else "JMP"
        operand = ((op & 7) << 8) | raw[1]
    elif op < 0xC0:
        name, operand = "CZP", (op & 15) * 4
    else:
        name, operand = "JCP", (nxt & ~63) | (op & 63)
    return Instruction(pc, raw, name, operand, nxt)


def successors(rom, ins, dispatch):
    """Conservative static edges. Return destinations belong to the call site."""
    name, nxt = ins.name, ins.following
    if name in ("RT", "RTS"):
        return ()
    if name in ("JMP", "JCP"):
        return (ins.operand,)
    if name == "JPA":
        values = dispatch.get(ins.pc, range(16))
        return tuple((nxt & ~63) + 4 * a for a in values)
    if name in ("CZP", "CAL"):
        # A callee can return normally or with a pending skip (RTS).
        return (ins.operand, nxt, decode(rom, nxt).following)
    if name in SKIPS:
        return (nxt, decode(rom, nxt).following)
    return (nxt,)


def reachable(rom, dispatch):
    pending, visited = [0, 0x3C], set()
    while pending:
        addr = pending.pop()
        if addr in visited:
            continue
        visited.add(addr)
        pending.extend(successors(rom, decode(rom, addr), dispatch))
    return visited


def read_image(path):
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as archive:
            members = [i for i in archive.infolist() if i.file_size == SIZE and not i.is_dir()]
            if len(members) != 1:
                raise ValueError("Expected one 2048-byte member in the archive")
            image = archive.read(members[0])
    else:
        image = path.read_bytes()
    if len(image) != SIZE:
        raise ValueError("Expected a complete 2048-byte uCOM-43 image")
    return image


def listing(rom):
    sha1 = hashlib.sha1(rom).hexdigest()
    reference = sha1 == ORIGINAL_SHA1
    annotations, dispatch = {}, {}
    if reference:
        meta = json.loads((HERE / "annotations.json").read_text())
        annotations = {int(k, 16): v for k, v in meta["notes"].items()}
        dispatch = {int(k, 16): v for k, v in meta["dispatch"].items()}
    live = reachable(rom, dispatch)
    # Group operands with their opcodes, including a two-byte opcode on a page's
    # last cell. Direct or indirect entries into an operand get a second view.
    starts = set(live)
    consumed = set()
    for addr in sorted(starts):
        size = len(decode(rom, addr).raw)
        consumed.update(advance(addr, i) for i in range(size))
    for addr in range(SIZE):
        if addr not in consumed:
            starts.add(addr)
            size = len(decode(rom, addr).raw)
            consumed.update(advance(addr, i) for i in range(size))
    missing = set(annotations) - starts
    if missing:
        raise ValueError(f"Annotation inside an operand: {sorted(missing)}")
    if len(consumed) != SIZE:
        raise AssertionError("Incomplete decode")
    header = [
        f"; uCOM-43, {SIZE} bytes, SHA-1 {sha1}",
        "; PC   bytes  instruction     | independent behavioral notes",
        "; * marks a conservative path from reset/INT, including calls and skips.",
        "; The decoded instruction operands use effective hardware values. The bytes column preserves every bit.",
    ]
    if reference:
        header.append("; 0x7D0 onward is the extra 48-byte dump region beyond the 2000-byte user mask.")
    result = list(header)
    for addr in sorted(starts):
        ins = decode(rom, addr)
        note = annotations.get(addr, "")
        suffix = " ; " + note if note else ""
        result.append(f"{addr:03X}{'*' if addr in live else ' '}  {ins.raw.hex(' ').upper():<5}  {ins.display():<10}{suffix}".rstrip())
    return "\n".join(result) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image", type=Path, help="Local 2 KiB binary or a zip containing one")
    parser.add_argument("listing", type=Path, help="Destination assembly listing")
    args = parser.parse_args()
    if args.image.resolve() == args.listing.resolve():
        parser.error("Choose a destination different from the source image")
    try:
        rom = read_image(args.image)
        text = listing(rom)
    except (OSError, ValueError, zipfile.BadZipFile) as exc:
        parser.exit(2, f"{exc}\n")
    args.listing.parent.mkdir(parents=True, exist_ok=True)
    args.listing.write_text(text)


if __name__ == "__main__":
    main()
