"""facts.py's loop statistic on a real decoded loop that is entered at its condition and calls a function."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import oss_tools

TOOLS = oss_tools.tools()
if TOOLS:
    oss_tools.require()
    import disasm  # noqa: E402  (from the jl8000-firmware-oss checkout JP8000_OSS names)
    import facts
    import h8s

PROGRAM = [(0x300, 'bra 0x308:8'), (0x302, 'inc.b r0l'), (0x304, 'jsr @0x400:24'),
           (0x308, 'cmp.b #0x8,r0l'), (0x30a, 'bne 0x302:8'), (0x30c, 'rts'), (0x400, 'rts')]


@unittest.skipUnless(TOOLS, 'JP8000_OSS names no jl8000-firmware-oss checkout')
class LoopSample(unittest.TestCase):
    def test_entries_count_the_jump_to_the_condition_not_returns(self):
        rom = bytearray(b'\xff' * disasm.ROM_SIZE)
        rom[0:4] = (0x300).to_bytes(4, 'big')
        for address, line in PROGRAM:
            mnemonic, _, operands = line.partition(' ')
            data = h8s.encode(mnemonic, operands, address, lambda t: int(t, 0))
            rom[address:address + len(data)] = data
        code = disasm.analyze(bytes(rom), [])[0]
        # One entry at the condition, then 7 runs of the body, each with a call whose return lands inside the loop.
        edges = [(0x300, 0x308, 1 << 1), (0x30a, 0x302, 7 << 1), (0x302, 0x304, 7 << 1), (0x304, 0x400, 7 << 1 | 1),
                 (0x400, 0x308, 7 << 1), (0x308, 0x30a, 8 << 1), (0x30a, 0x30c, 1 << 1)]
        self.assertEqual(facts.loop_sample(edges, [(0x302, 0x30a)], code), {0x302: (7, 1)})


if __name__ == '__main__':
    unittest.main()
