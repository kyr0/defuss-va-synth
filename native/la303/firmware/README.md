# LA-303 controller firmware

The 2,048-byte `firmware/la303.bin` executes on the NEC µPD650C board model. The program performs key scanning, pattern and track editing, sequencing, and the actual multiplexed pitch, accent, slide and gate writes. Its only inputs during execution are the controller pins and the three battery-backed RAM chips. A synthesizer instance does not need a copy of the original ROM.

## Rebuild

Run these commands from the repository root after `make setup`, which installs pycparser 3.0 into `tmp/venv`. Firmware compilation also uses the host C preprocessor.

```sh
tmp/venv/bin/python native/la303/firmware/build.py --output output/la303.bin --symbols output/la303-symbols.json
cmp output/la303.bin firmware/la303.bin
tmp/venv/bin/python native/la303/romtools/verify.py --binary output/la303.bin
```

`make la303-rom` rebuilds `firmware/la303.bin` itself; `make la303-check` runs these three steps, and the gate runs it as the rule `la303.build`. VERIFIED: the build reproduces the tracked image byte for byte.

The last command needs a C++17 compiler and the vendored board core. Its synthetic inputs compare the compiler's logical instruction stream with the linked ROM, including port traffic and memory. The hardware differential tests independently replay panel and clock inputs captured on the original controller. See [the reference suite](../../../tests/la303/reference/) and [the disassembly and board observations](../analysis/).

## Source and target

`controller.c` uses a C subset for a four-bit accumulator machine. Each `r[address]` is a physical nibble. Arithmetic assignments wrap modulo 16. `overflow()` and `add_carry()` expose the hardware carry from the preceding addition. `f[0]` through `f[3]` select bits in the CPU flag register. `f[4]` through `f[7]` share the four bits of the internal RAM nibble at `0x08`. The panel status and bar counter occupy `0x1B` and `0x13`/`0x14` respectively. The sampled track selector is at `0x25`, and `0x15` holds the effective track row after the bar offset. Pin access, indexed RAM transfers and write strobes lower to NEC instructions. There is no host dispatch table. The program uses named registers for persistent state and reuses a few scratch registers in mutually exclusive operations. For example, a stopped track edit can use the pitch and flags registers to preserve its starting measure.

`build.py` preprocesses the C, parses its syntax and emits native instructions. Pure leaf functions can receive a nibble in the accumulator. Other functions communicate through named internal RAM locations. The linker resolves labels, keeps conditional skips attached to their following instruction, and bridges the sequential program counter's 256-byte wraps. Local jumps have a 64-byte reach. Low aligned functions can use the single-byte page-zero call instruction. The optimizer checks the three-entry hardware return stack. The reset vector is at `0x000`, the interrupt vector at `0x03C`, and the highest executable address is `0x7CF`. The remaining 48 bytes of the image are padding. The firmware polls the latched 1.8 ms interrupt input with TIT.

The pattern editor supports step-time entry and TAP review. In Pattern Write during playback, CLEAR arms real-time writing. An empty take keeps the metronome running. A TAP consumes a queued pitch, and held TAP or a white key extends it across grid cells. During the first two clock phases the metronome can borrow the pitch and gate pins. The controller restores a held note before sounding a queued TAP. After the first recorded bar the controller resumes playback. On the final stopped TIME review step, it merges the staged pitch and flag data into battery RAM.

## Board interface

| Observable | Encoding |
| --- | --- |
| Pattern RAM | Pitch at `0x400 + 0x200 × group + 0x100 × section + 16 × slot + step`. Flags at pitch address + `0x80`. |
| Pitch and flags | C...C′ = 0...12, rest = 15, end = 14. A 13 at step 15 selects triplets. Flag bits 0...3 are octave down, octave up, accent and slide. A tie repeats the pitch with slide on its preceding cell. |
| Pitch-edit buffer | Ordinal 0...15 descends from `0x27F` for pitches and `0x2FF` for flags. |
| Track RAM | For zero-based bar `b` and track `t`, address is `0x100 × ((b >> 4) & 3) + 16 × min(t + (b >> 6), 6) + (b & 15)`. Pattern/section occupies that address, semitone transpose its companion at +`0x80`. |
| Track markers | D.C. low/high at `0x370+t` / `0x3F0+t`. Segno low/high at `0x378+t` / `0x3F8+t`. |
| Board pins | H selects key/LED columns. H=15 exposes RUN, TAP and the 24 PPQN clock on A. D/F/E address the RAM, C carries its data and I0 writes it. I1 strobes the pitch and E0 accent latches and controls slide. I2 drives gate. |

The symbol-map option reports this program's linked function addresses. An original-format battery dump can be exchanged between controllers. A live CPU snapshot also contains a specific ROM's program counter, return stack and scratch registers and must be resumed with its matching firmware. Differential evidence covers the board model; physical NEC silicon and analog-component variation require separate measurements.
