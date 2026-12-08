"""Compare the listing's instructions with an independent GNU objdump linear sweep of the same image.

Usage: python3 -I re/jp8000/crosscheck.py OBJDUMP.txt h8.lst
OBJDUMP.txt comes from `h8300-hms-objdump -b binary -m h8300s -D ROM` (Debian package binutils-h8300-hms).
Only addresses where both disassemblers start an instruction are comparable: a linear sweep desynchronizes in data.
Exits non-zero when a length or mnemonic differs, except at the last instruction before a gap in objdump's output.

VERIFIED: objdump is an independent decoder implementation, so agreement checks the vendored decoder rather than
restating it; on v1.05 all 60,539 comparable instructions of the six-trace listing agreed.
"""
import re
import sys
from itertools import pairwise
from pathlib import Path

ALIAS = {'PUSH': 'MOV', 'POP': 'MOV', 'ORC': 'OR', 'ANDC': 'AND', 'XORC': 'XOR'}


def mnemonic(op):
    base = op.split('.')[0]
    return ALIAS.get(base, base)


def main(objdump_path, listing_path):
    rows = []
    for line in Path(objdump_path).read_text().splitlines():
        m = re.match(r'\s+([0-9a-f]+):\t((?:[0-9a-f]{2} )+)\s*\t(\S+)', line)
        if m:
            rows.append((int(m.group(1), 16), m.group(3).upper(), len(m.group(2).split())))
    # objdump continues long instructions on lines without a mnemonic, so length = distance to the next one.
    theirs = {a: (b - a, op, shown) for (a, op, shown), (b, _, _) in pairwise(rows)}
    ours = {}
    for line in Path(listing_path).read_text().splitlines():
        m = re.match(r'  ([0-9a-f]{6})  ([0-9a-f]+) +(\S+)', line)
        if m and not m.group(3).startswith('.'):
            ours[int(m.group(1), 16)] = (len(m.group(2)) // 2, m.group(3))
    both = [a for a in ours if a in theirs]
    # A gap (objdump printed data) makes the distance longer than the bytes objdump showed for that instruction.
    length = [a for a in both if ours[a][0] != theirs[a][0] and not (theirs[a][0] > 10 or theirs[a][2] == ours[a][0])]
    names = [a for a in both if mnemonic(ours[a][1]) != mnemonic(theirs[a][1])]
    print(f'listing={len(ours)} comparable={len(both)} length_mismatch={len(length)} mnemonic_mismatch={len(names)}')
    for a in (length + names)[:20]:
        print(f'{a:06x} ours={ours[a]} objdump={theirs[a]}')
    return 1 if length or names else 0


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    sys.exit(main(*sys.argv[1:]))
