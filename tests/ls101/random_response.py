"""Identify the six-bit clock-to-DAC increments from a measured black-box trace."""

import json, sys
from pathlib import Path

snapshots = json.loads(Path(sys.argv[1]).read_text())["clock/random-period"][::2]
values = [0] * 256
seen = set()
prev = 0
prev_addr = 0
wrapped = False
for pins, ram in snapshots:
    addr = ram[0x14]
    delta = (pins[2] - prev) % 64
    if not delta:
        raise ValueError("No random DAC change")
    if addr in seen and values[addr] != delta:
        raise ValueError("Response not reproducible")
    if addr < prev_addr:
        wrapped = True
    values[addr] = delta
    seen.add(addr)
    prev = pins[2]
    prev_addr = addr
if not wrapped:
    raise ValueError("Trace ends before one full period")
Path(sys.argv[2]).write_text(json.dumps(values) + "\n")
