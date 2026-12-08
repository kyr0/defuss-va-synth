# LT-8000 firmware analysis

These tools run an LT-8000 v1.05 flash image in an instrumented emulator and turn what it executes into a labelled H8S listing, a ROM map and the ESP DSP microcode of all four chips. Their last steps write `symbols.txt` and `facts.txt`. From these the jp8000-firmware-oss repository regenerates assembler source that rebuilds the image byte for byte. Everything goes to `output/re/jp8000/`, which git ignores: it contains original vendor's code and data and stays private. The exporters share that repository's disassembler, so `JP8000_OSS` in `.env` must name a checkout of it.

```mermaid
flowchart LR
  ROM["input/jp8000.bin"] --> D["h8decode (vendored H8S decoder)"]
  ROM --> P["probe engine + trace.ts"]
  D --> T["h8decode.tsv"]
  P --> C["coverage, transfers, H8 RAM"]
  P --> E["ESP program dumps"]
  T --> M["h8map.ts"]
  C --> M
  M --> L["h8.lst, h8.json"]
  L --> X["export-symbols.py"]
  E --> X
  X --> SY["symbols.txt"]
  P --> W["event windows"]
  W --> F["facts.py"]
  SY --> F
  F --> FT["facts.txt"]
  E --> S["esp.py (JP8000_OSS)"]
  S --> SL["esp/*.lst"]
```

## Run

`make firmware`, then `make re-jp8000`. The target needs Emscripten 5.0.4 in `tmp/emsdk` (see the main README) and Bun, and takes about a minute. It runs these steps:

| Step | Tool | Result |
|---|---|---|
| Decode every even address | `h8decode.cpp`, built with `em++` | `h8decode.tsv`: address, length, text |
| Build the instrumented engine | `probe-build.py` | `tmp/re/probe/engine/` |
| Run six scenarios in parallel | `trace.ts` | `trace-<scenario>/`: `trace.bin`, `edges.bin`, `sram.bin`, `onchip.bin`, `esp/<checkpoint>.bin`; `trace-events/events/*.bin` |
| Follow control flow from the vectors and every observed transfer | `h8map.ts` | `h8.lst`, `h8.json` |
| Describe each ESP dump | `$JP8000_OSS/esp.py` | `esp/<checkpoint>.lst` |
| Export entry points and data regions | `export-symbols.py` | `symbols.txt` |
| Reduce the traces to per-function observations | `facts.py` | `facts.txt` |

The scenarios are: `midi` (boot, all 128 programs with a chord, every controller, SysEx data requests), `panel` (every front-panel switch and fader, with notes), two power-ons with switches held, using the combinations that Gearmulator's panel code names for the test and version modes, `events` and `explore`. `events` measures one 0.25 s window per stimulus: four idle windows, then each kind of MIDI message, each controller number, each SysEx kind, each switch and each fader. The probe counts every edge, so a window's edges show what that stimulus ran beyond idle and how often each loop turned. `explore` is a seeded random walk of 3,000 steps over switches, menu steps, faders, notes, program changes, controllers, parameter SysEx and clock, which reaches code the fixed scenarios miss.

`facts.py` turns this into `facts.txt`. For each function it lists the event windows that ran it, or the whole traces that did. It also lists the observed targets of indirect calls and jumps, the observed jumps into the middle of another function, and per loop the mean iterations per entry. The disassembler prints these facts above each function and loop.

The decoder is Gearmulator's own H8S disassembler, the decoder the emulator runs, so the listing covers exactly the instructions the emulation implements. The probe build copies `vendor/gearmulator` to `tmp/re/probe/src` and patches only that copy. One patch lets the bridge pass MIDI real-time bytes (F8 to FF), which the shipped bridge drops; with it the clock, start and stop windows of the `events` trace run `midi_get_clock` and its neighbours. The copy records each executed instruction start, each byte read from ROM, each read outside the executing instruction (a data read), each interrupt entry, and every distinct pair of an instruction and its successor. A successor other than the next instruction is a transfer, and one that leaves the stack pointer 4 lower is a call. The trace resolves the function pointers and jump tables that static flow cannot follow. `crosscheck.py` compares the listing with a GNU objdump disassembly.

## Results for v1.05

VERIFIED: with all six traces, `h8map.ts` lists 1,088 functions, 61,871 instructions and 196,586 code bytes. Every one of the 37,298 executed instruction starts is in the listing. Static flow from the vectors alone reached 83 functions and 9,536 bytes, because most calls go through registers (`JSR @ERn`).

VERIFIED: GNU objdump 2.16.1 (Debian `binutils-h8300-hms`, `-m h8300s`) agrees with the listing on length and mnemonic at all 60,539 addresses where both start an instruction (`crosscheck.py`).

VERIFIED: none of the 120,000 ROM bytes read as data lies inside a listed instruction: the firmware does not read its own code as a table.

VERIFIED: the H8 assembles the microcode per patch. Across the 128 programs, each chip core ran between 7 and 49 distinct program structures (words compared without their coefficient byte). The fragments are stored as big-endian 32-bit words between 0x4D46C and 0x53E8C. No dump contains an operation outside those that `ESPCore::step` implements.

VERIFIED: per the board code (`je8086devices.h`), audio flows from chip 0 through chips 1 and 2 to chip 3, whose shared-memory (GRAM) entries 0xE8 and 0xEC are the left and right output. Chip 0 has 2^17 and chip 3 2^19 words of delay memory; chips 1 and 2 have none.

| Range | Content | Evidence |
|---|---|---|
| 0x000000–0x0000FF | vector table, reset at 0x200 | read |
| 0x000200–0x03C8FF | H8 code with interleaved tables | traced and listed |
| 0x03D372–0x04D345 | demo songs: eight Standard MIDI Files, format 0, 96 ticks per quarter note | MThd headers; pointer table at 0x774a4; never read in the traces |
| 0x04D300–0x053FFF | ESP microcode fragments and their tables | read; matches the dumped words |
| 0x0562B6 | 128 patches of 0xA0 bytes, then 64 performances of 0x180 bytes | first names "Spit'n Slide Bs", "Chariots" |
| 0x077C00–0x07FFFF | erased (0xFF) | |

The traces run no factory reset, bulk dump or menu navigation beyond single switch presses. Code that only those paths reach is not traced; `export-symbols.py` adds the untraced spans that decode as self-contained code.
