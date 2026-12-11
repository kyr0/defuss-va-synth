# LA-303 engine

One WASM instance contains one uCOM-43 controller, its panel and three battery-backed RAM chips, the tempo clock, MIDI driver, and the analog voice. The controller fetches the 2,048-byte program built from the libre firmware source. The program and the CPU use the same path for live and offline play. In live play the instrument's render worker owns the instance and the AudioWorklet reads its PCM.

The port uses the unmodified Lemus board and voice at commit `295a68f5f30896d67d532f4cdf606d0aaae00189`. Its voice runs the circuit at 2×, 4× or 8× audio rate when required, with a second oversampling stage in the oscillator. VERIFIED: the engine uses Lemus's calibrated unit 2 (`unitCalibration(2)` in `engine.cpp`) with its factory trims: 500 Hz filter ring at the service test point and the default 2,300 Hz full-cutoff control. Notes at MIDI velocity 100 and above assert accent; overlapping held notes slide. New MIDI notes take priority over the sequencer; the next sequencer gate takes over after the last MIDI note releases. Audio rendering uses sample offsets directly. [Upstream source and licenses](../../../vendor/lemus-tb303/SOURCE.txt)

## Build

From the repository root, after `make setup` (which installs the pinned Zig through mise):

```sh
make la303-engine
```

It builds the libre controller (`make la303-rom`) first. VERIFIED: both rebuild the tracked files byte for byte (`make la303-check` for the ROM, `tests/la303/release.test.ts` for the WASM).

The qualified toolchain is Zig 0.14.1 (Clang, LLD, libc++, wasi-libc) and Node for the standalone-module check. The script embeds `firmware/la303.bin`, links a fixed 4 MiB memory, and checks that the result instantiates with zero host imports. Private reference ROMs are loaded at runtime for differential tests. The C++ interface and analog board form an AGPL-3.0-only engine. The vendored CPU is BSD-3-Clause. Runtime notices are in [runtime-licenses](../../../vendor/lemus-tb303/runtime-licenses/). [Zig 0.14.1 source](https://github.com/ziglang/zig/tree/0.14.1/lib)

## Raw ABI

Instantiate the module, call `_initialize()` once, then `la_init(rate)` with a rate of 8,000–192,000 Hz. Initialization returns 1 on success. A second initialization starts a fresh unit.

| Export | Contract |
|---|---|
| `la_render(n)` | Render 0–128 frames and return the pointer to the reusable mono float32 block. Other counts return a null pointer. |
| `la_control(i, v)` | Indices 0–6 set tuning, cutoff, resonance, env mod, decay, accent and volume (0–127). Index 7 selects saw (0) or square (1). Tuning 64 is the center detent. Volume 0 operates the power switch and preserves battery RAM. |
| `la_mode(i)`, `la_track(i)` | Track Write, Track Play, Pattern Play, Pattern Write are 0–3. Track 1–7 is 0–6. |
| `la_key(i, down)` | Drive the physical panel input; indices follow `Machine::Key` in the vendored board header. Physical panel keys must be held across the firmware's scan. |
| `la_run(on)`, `la_tempo(bpm)` | RUN latch and the 40–300 BPM internal 24 PPQN oscillator. |
| `la_sync(external)`, `la_clock(high)` | Choose the external clock and supply explicit levels. Each rising/falling pair is one clock cycle. |
| `la_midi(status,a,b)` | Direct notes, velocity/accent, sustain CC64, panel controllers, external MIDI clock and transport. CC120 or `la_panic()` silences the output and stops the sequencer. CC123 releases held MIDI notes. |
| `la_ram()`, `la_set_ram(ptr,n)` | Snapshot the 3,072 nibbles into writable staging memory. Edit it and return the same pointer with length 3,072. An invalid nibble or length rejects the complete operation; success returns 1. |
| `la_rom_buffer()`, `la_load_rom()` | Write exactly 2,048 bytes to the staging buffer then load. The caller validates image identity before writing. Success resets the CPU, retaining battery RAM. |
| `la_cpu_ram()` | Snapshot the 128-address internal nibble space, including its unmapped interval, through the upstream CPU-state serializer. |
| `la_state(i)` | 0 RUN, 1 raw pitch DAC, 2 effective gate, 3 effective accent, 4 effective slide, 5 illuminated-panel bit mask (`Machine::Led` order, threshold 0.2), 6 mode, 7 track, 8 effective MIDI note, 9 physical strobe count, 10–12 raw board gate/accent/slide, 13 CPU PC, 14 instantaneous LED matrix. |
