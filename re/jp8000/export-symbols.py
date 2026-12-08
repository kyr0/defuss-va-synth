"""Write symbols.txt for jp8000-firmware-oss from the traced analysis (re/jp8000 output).

Usage: JP8000_OSS=CHECKOUT python3 re/jp8000/export-symbols.py OUTDIR ROM symbols.txt
OUTDIR is output/re/jp8000: h8.lst (h8map.ts, all traces merged) and trace*/esp/*.bin (trace.ts).

The file holds addresses and counts only, no firmware bytes:
  func, label    every function entry, and each jump target that flow from the entries does not reach itself
  code           code reached only by returning to it
  static         start of an untraced span that decodes as self-contained code (see static_spans)
  patches, performances   the preset tables, found by their first names as gearmulator's rom.cpp does
  esp            runs of 32-bit words whose operation and operand bits match words the ESP chips ran
VERIFIED: the export checks that the oss disassembler decodes every listed instruction at the listed length before
adding static spans; it may decode more (jump-table cases, functions only data points to).
"""
import glob
import re
import sys
from pathlib import Path

import oss_tools

oss_tools.require()
import disasm  # noqa: E402  (from the jp8000-firmware-oss checkout)
import h8s  # noqa: E402

CODE_END = 0x3d000  # VERIFIED: above this, up to the ESP tables, the bytes decode poorly and hold demo data


def listing(path):
    functions, labels, code = [], [], {}
    for line in Path(path).read_text().splitlines():
        m = re.match(r'(sub|loc)_([0-9a-f]{6}):', line)
        if m:
            (functions if m.group(1) == 'sub' else labels).append(int(m.group(2), 16))
        m = re.match(r'  ([0-9a-f]{6})  ([0-9a-f]+) +(\S+)', line)
        if m and not m.group(3).startswith('.'):
            code[int(m.group(1), 16)] = len(m.group(2)) // 2
    return functions, labels, code


def traced_entries(rom, functions, labels, code):
    entries = [(a, 'func', None) for a in functions]
    _, _, found_labels, _ = disasm.analyze(rom, entries)
    entries += [(a, 'label', None) for a in labels if a not in found_labels]
    while True:
        found = disasm.analyze(rom, entries)[0]
        # disasm.py also decodes jump-table cases and functions only data points to, so it may find more than the
        # listing; every listed instruction must still come out at the listed length.
        bad = sorted(a for a, length in code.items() if a in found and found[a][0].length != length)
        if bad:
            raise SystemExit(f'oss flow decodes {len(bad)} listed instructions at another length, first {bad[0]:#x}')
        missing = sorted(set(code) - set(found))
        if not missing:
            return entries
        entries.append((missing[0], 'code', None))


def static_spans(rom, code):
    """Untraced spans below CODE_END that decode linearly without error, end exactly at the span end on a return
    or jump, and branch only to instruction starts. Returns the start of each function-like piece."""
    covered = bytearray(len(rom))
    for a, n in code.items():
        covered[a:a + n] = b'\1' * n
    starts, a = [], 0x1000
    while a < CODE_END:
        if covered[a]:
            a += 1
            continue
        s = a
        while a < CODE_END and not covered[a]:
            a += 1
        p = s
        while p < a and rom[p] == 0xff:
            p += 1
        if p % 2 or p >= a:
            continue
        pieces, insts, ok = [p], [], True
        while p < a:
            decoded = h8s.decode(rom, p)
            if not decoded:
                ok = False
                break
            insts.append((p, decoded))
            p += decoded[0].length
            if decoded[0].mnemonic in ('rts', 'rte', 'bra', 'jmp') and p < a:
                pieces.append(p)
        if not ok or p != a or insts[-1][1][0].mnemonic not in ('rts', 'rte', 'bra', 'jmp'):
            continue
        bounds = {q for q, _ in insts}
        if all(t is None or t in bounds or t in code
               for q, (f, v) in insts for t in [disasm.flow(f, v, q)[1]]):
            starts += pieces
    return starts


def esp_runs(rom, dumps):
    """Aligned runs of at least 16 words that match a dumped ESP word except for the coefficient byte."""
    shapes = set()
    for path in dumps:
        data = Path(path).read_bytes()
        shapes |= {int.from_bytes(data[i:i + 4], 'little') & ~0xff for i in range(0, len(data), 4)} - {0}
    runs, start = [], None
    # One step past the scanned range ends a run that reaches it.
    for a in range(0x48000, 0x60004, 4):
        w = int.from_bytes(rom[a:a + 4], 'big') if a < 0x60000 else None
        if w and (w & ~0xff) in shapes:
            start = a if start is None else start
        elif w == 0 and start is not None:
            continue
        else:
            if start is not None and a - start >= 64:
                end = a
                while int.from_bytes(rom[end - 4:end], 'big') == 0:
                    end -= 4
                runs.append((start, (end - start) // 4))
            start = None
    return runs


def main(outdir, rom_path, out_path):
    rom = Path(rom_path).read_bytes()
    functions, labels, code = listing(Path(outdir) / 'h8.lst')
    entries = traced_entries(rom, functions, labels, code)
    traced = len(entries)
    entries += [(a, 'static', None) for a in static_spans(rom, code)]
    name = rom.find(b"Spit'n Slide Bs ")
    entries += [(name, 'patches', '128'), (name + 128 * 0xa0, 'performances', '64')]
    entries += [(a, 'esp', str(n)) for a, n in esp_runs(rom, glob.glob(f'{outdir}/trace*/esp/*.bin'))]
    with open(out_path, 'w') as out:
        out.write('# LT-8000 v1.05 code entry points and data regions (re/jp8000/export-symbols.py).\n'
                  '# address kind [arg]. Code kinds: func (call target), label (indirect jump target), code\n'
                  '# (reached only by a return) from executing the firmware; static (decodes as self-contained\n'
                  '# code, never ran). Data kinds with a count: patches, performances (records), esp (words).\n'
                  '# Addresses and counts only: no firmware bytes.\n')
        out.writelines(f'{a:06x} {kind}{" " + arg if arg else ""}\n' for a, kind, arg in sorted(entries))
    print(f'{traced} traced entries, {len(entries) - traced} static and data entries')


if __name__ == '__main__':
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
