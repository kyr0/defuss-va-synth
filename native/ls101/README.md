# defuss LS-101 controller

The 2,048-byte program runs on a TMP80C49-compatible CPU with 128 bytes of internal RAM. The LS-101 WebAssembly engine embeds the same image available in `firmware/ls101.bin`. The synthesizer package and the C firmware use GPL-3.0-only. The CPU interpreter uses BSD-3-Clause.

## Build

```sh
make setup        # once: pycparser 3.0 into tmp/venv, besides the rest of the toolchain
make ls101-rom    # native/ls101/controller.c -> firmware/ls101.bin
make ls101-engine # the voice, the MCS-48 CPU, the board and the ROM -> engines/ls101_engine.wasm
node scripts/ls101-readouts.mjs # after a calibration change: the site's readouts from the engine
make docs && make start   # the instrument at http://127.0.0.1:4173/docs/ls101/
```

The ROM needs only the C preprocessor (`cc -E`), Python and pycparser. `build_rom.py` is a small compiler backend: it parses `controller.c`, binds the named globals to CPU registers, lays out calls and page-local branches, and links the observed random response (`random-response.json`) into its own data page. Its output is an executable MCS-48 program; it reads no reference ROM or disassembly. `random-response.json` holds the 256 increments of the random DAC per clock, identified by `tests/ls101/random_response.py` from a black-box trace of the original running: data observed from the original's behavior, not copied from its image. The engine is linked by `scripts/build-ls101.py` with the clang and wasm-ld of the repository's emsdk (`tmp/emsdk`, the toolchain of the other engines), freestanding, without libc. VERIFIED: both builds reproduce the tracked files byte for byte (`tests/ls101/build.test.ts`). The panel's readouts (`docs/ls101/src/readouts.json`) come from the engine's `ls_readout` export, which runs the same calibration functions as the voice; `tests/ls101/readouts.test.ts` fails when the two differ. [C firmware](controller.c) · [Backend](build_rom.py) · [Calibration](calibration.h)

Why the emsdk clang and not the clang 19.1.7 the LS-101 was first built with: one pinned toolchain builds every engine here. VERIFIED: the emsdk build renders all 285 scored cases bit for bit like the module the audio comparison qualified (`evidence/ls101-engine.json`, `tests/ls101/pcm.test.ts`).

## Controller interface

| Internal RAM | Meaning at the completed panel scan |
|---|---|
| `00–07` | CPU register bank 0, scratch |
| `08–09` | First hardware return-stack entry |
| `0a–0d` | Four keyboard columns. Set bit means a closed contact, key index = column × 8 + bit |
| `0e` | Winning physical key index, retained on release |
| `0f–12` | Four captured arpeggiator columns |
| `13` | Six-bit random DAC in the low bits, key-release qualification in the high bits |
| `14` | Unsigned random-response cursor, including wrap and skipped increments |
| `15` | One-hot LOAD, PLAY, DOWN, UP/DOWN, UP in bits 0–4, HOLD in bit 5, transpose lamp inactive in bit 6, effective gate in bit 7 |
| `16` | Signed keyboard transpose added to the range DAC |
| `17` | Octave selector and LFO-trigger flag. Recording and playback can remove the octave contribution within each scan |
| `18` | Last selected musical pitch, including the recording register where applicable |
| `19` | Previous six ordinary panel buttons. The transpose modifier is read separately |
| `1a` | Keyboard DAC value before adding 5 and masking to six bits |
| `1b` | Sequencer cursor, with 1b as the before-first-step sentinel. Its high bit debounces rest entry |
| `1c–7f` | 100 battery-backed steps. Zero ends playback. Bit 7 sounds a note, bit 6 marks legato or a rest, and the low six bits carry pitch |

The original shares the register-bank and return-stack address space with work RAM. The C firmware commits the same application locations and keeps calls one level deep, including the reset-time service call. Saved sequencer RAM can transfer between the two images. Whole-CPU save states contain return PCs belonging to the running program.

| Physical interface | Behavior |
|---|---|
| BUS bits 0–5 and P1 | Four active-low keyboard columns, the range/register/trigger column and the button column |
| BUS bits 7–6 | Select keyboard, range, random or the unused DAC destination. The low six data lines are inverted. The program parks the mux before changing destinations |
| P2 bits 0–2 | Decode the panel mode lamp |
| P2 bits 3–7 | Portamento inhibit, active-low clock reset, active-low HOLD lamp, transpose lamp, active-low gate |
| T0 and T1 | Active-low hold pedal and inverted external clock |
| Reset with LOAD and KEY TRANSPOSE | Enter the five-position DAC/gate service routine. HOLD returns to normal operation |

For ordinary GATE+TRIG play, the latest closing contact wins. A released winner falls back to the lowest held contact. GATE and LFO select the lowest held contact. Multi-note arpeggios retain their captured chord with HOLD. A nonlegato sequence step uses one scan for gate-off before committing the next pitch. The falling clock edge leaves a sounding step gated. The VCO, filter and VCA remain in the audio-rate model.

## Reference and reproduction

The behavioral annotations were written against Joe Britt's disassembly at commit `708cde01906312de7801204989628aa4610a4e45`. The oracle was exercised on the supplied image before the C firmware was written. The annotation command applies independent address-indexed notes to a local copy. Both reference inputs stay outside the release. [Disassembly](https://github.com/joebritt/SH101_Disassembled/tree/708cde01906312de7801204989628aa4610a4e45) · [Annotations](annotations.json)

```sh
python3 native/ls101/annotate.py ../SH101_Disassembled/SH101.asm output/original-annotated.asm
git clone https://github.com/lemus-dev/lemus.git ../lemus
git -C ../lemus checkout 650f3ca7ace2f7570725eda9ca46f98e8e4b3d1b
make ls101-oracle LEMUS=../lemus LS101_ORIGINAL_ROM=/path/to/original-rom.bin
bun test tests/ls101
```

The native comparator runs both images on the pinned, unmodified Lemus board, which it compiles with the host's `c++`; Lemus and the original ROM are not in this repository. The always-available test replays compressed original pin/RAM observations through the distributed WebAssembly engine. Read and write the board through its `ls_matrix`, `ls_next_latch`, `ls_run_cycles`, `ls_pins` and `ls_ram_address` exports. The fixture code supplies a working example.

| Observation | Tested boundary |
|---|---|
| Original and C ROM, 85 scenarios | 2,410 observations after a timed dwell and the next P2 latch |
| Original and C ROM, 38 directed and seeded mixed scenarios | 1,896 observations at specified scan boundaries, including single-scan transitions |
| Fields per observation | Three DACs, gate, clock reset, portamento inhibit, lamp mask and all 118 RAM bytes from 0a through 7f |
| Timing | Separate free-running samples and cycle counts for onset/release across all 32 keys |

VERIFIED: All fields matched at the 4,306 latch observations. At arbitrary wall-clock times the original and candidate can occupy different instructions in the same scan. The fixed-time suite records those differences separately. The evidence contains every discrepancy and the per-key timing measurements. Physical-board operation has not been measured. [Controller results](../../evidence/ls101-controller.json) · [Cycle measurements](../../evidence/ls101-timing.json) · [Lemus board](https://github.com/lemus-dev/lemus/tree/650f3ca7ace2f7570725eda9ca46f98e8e4b3d1b/machines/sh101)
