"""The ESP JIT descriptor written by the vendored esp.hpp and read by src/jit/esp.ts must have the same length."""
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
native = {int(n) for n in re.findall(r"uint32_t d\[(\d+)\] = \{\};", (root / 'vendor/gearmulator/source/ronaldo/esp/esp.hpp').read_text())}
host = {int(n) for n in re.findall(r"const desc=new Uint32Array\(memory\.buffer,address,(\d+)\)", (root / 'src/jit/esp.ts').read_text())}
if len(native) != 1 or native != host:
    sys.exit(f'ESP descriptor length differs: vendor/gearmulator/source/ronaldo/esp/esp.hpp {sorted(native)} vs src/jit/esp.ts {sorted(host)}. '
             'Change both, rebuild the engines and tests/esp/chip/oracle.wasm, then requalify.')
