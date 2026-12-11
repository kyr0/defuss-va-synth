# Agent memory

<!-- One tagged line per durable fact NOT derivable from code, git or docs:
- VERIFIED[scope] fact BC evidence
- HYPOTHESIS[scope] claim BC observation; falsifier=`cmd`
- UNKNOWN[scope] gap BC missing evidence
[scope] = the narrowest path|module|command|condition the evidence covers, not a topic: the entry decides nothing
outside it, and recurrence inside one subsystem never widens it.
Every line carries its BC and stays within 240 chars. Replace stale lines instead of appending.
Mechanizable lessons belong in tests or .vae/VERIFY.py.
Budget 4 KiB (`vae.py doctor --repo .`); entries are injected at session start. -->
- VERIFIED[scripts/build-engines.py] emsdk 5.0.4 in tmp/emsdk rebuilds both engines from vendor/gearmulator byte-identically in a fresh --work dir BC 2026-12-03 evidence/clean-engine-build.json.
- VERIFIED[requalify] qualify.mjs and tests/oracle/compare_controls.mjs accept a prior receipt (.json) as the native digest source when the private PCM is absent BC 2026-12-03 receipts.
- VERIFIED[scripts/bench.mjs] asserts PCM SHA-256 = native digest; other jobs on this host swing timings ±15%, so judge speed only by interleaved A/B pairs (one render per node process) BC 2026-12-03 runs.
- VERIFIED[src/jit/dsp563.ts] region entry guards: a wrong SR mode or S1 returns -1 (recompile at most 8 times); hot DSP loops run with S1 set and switch M6 between modulus values, so guards must be per mode, not per value BC 2026-12-03 probe build.
- VERIFIED[firmware] the Virus power-on program is transposed -12 (CC93=64 reads as 0); JP program 1 (PC 0) sounds an octave below MIDI pitch BC 2026-12-03 YIN on input/*.bin.
- VERIFIED[demo/browser_check.py] Playwright lives in tmp/venv (`make setup`); the Makefile puts tmp/venv/bin first on PATH, so call it via make or that PATH BC 2026-12-03 gate hook ran make e2e without it.
- VERIFIED[virus firmware] code is patched at run time (a9f, 2af0b jses<->nop; e3c, e20 jmp targets; d9b move #imm); dsp563.ts learns versions per address BC 2026-12-03 P-word probe + learned list.
- VERIFIED[src/jit/dsp563.ts] lowering wasm-jit.inc's compile threshold (run.count >= 64) to 16 or 256 is a differential test: 256 exposed SUB #xx at bit 0 (interpreter: bit 24) BC 2026-12-03 digest mismatch.
- VERIFIED[tmp/probe] rsync -a from vendor restores old mtimes and links stale probe objects; use rsync -r --checksum, copy synthLib/buildconfig.h and touch the sources BC 2026-12-03 wasm-ld undefined va_probe_*.
- VERIFIED[src/jit/esp.ts] JP generated code is instruction-bound; ablate in a harness (capture segment modules, call via a Wasm dispatcher) before A/B: V8 already drops unused pure ops but never unused loads BC 2026-12-03 codegen runs.
- VERIFIED[tests/esp/chip] oracle.wasm is prebuilt from tests/esp/oracle.cpp + vendor esp.hpp; rebuild with `sh tests/esp/build-oracle.sh vendor/gearmulator tests/esp/chip` after any esp.hpp change BC 2026-12-03 stale desc.
- VERIFIED[firmware] JP PC N loads patch-table entry N (0xa0-byte records), Virus B bank A single N; JP DT1 is F0 41 10 00 06 12 (model 00 06, not 6A), amp 01 00 40 36-39; Virus CC 59-61/63 BC renders + probe 2026-12-05.
- VERIFIED[host build] Apple ld rejects the macOS 27 SDK (tapi arm64e.x1); SDKROOT=…/MacOSX26.sdk (.env) links native C++ (tests/la303), else em++ from tmp/emsdk + node BC 2026-12-10 probe.
- VERIFIED[engines] the JP-8000 answers a note 96 ms late 1 s after a program change and within 4 ms from 1.37 s; the Virus B drops an edit in the program change's frame and applies one 480 frames later BC offline probes 2026-12-03.
- VERIFIED[vendor/gearmulator wasmApi] gearmulator_wasm_api.cpp's MIDI input drops every byte F1-FF outside SysEx and has no running status, also in the shipped engines; re/jp8000/probe-build.py patches its copy to pass F8-FF BC 2026-12-04 midi_get_clock ran only after the patch.
- VERIFIED[vendor h8s.hpp] ccrflags_val sets N from a C int, so dec.b/inc.b and similar on bytes >= 0x80 leave N wrong (hardware: bit 7); differential tests must draw byte values from the range the firmware reaches BC 2026-12-04 key_up mismatch at counter 0x80.
- VERIFIED[oss-firmware/jp8000 H8FLAGS] GCC 16.2 h8300 with -fcall-saved-r2 miscompiles sibling calls that pass a third argument (er2 restored before the jmp, argument dropped); keep -fno-optimize-sibling-calls BC 2026-12-04 modulation.c asm.
- VERIFIED[oss-firmware/jp8000 H8FLAGS] the firmware aligns longs to 2 bytes (tempo records 6 bytes apart); GCC h8300 -mh aligns them to 4 unless -malign-300 BC 2026-12-04 clock_hold_tempo mismatch.
- VERIFIED[oss-firmware/jp8000 oss-audio] a faster C boot loses fewer LFO passes (688 fns: 5 ahead), heard as another take; render.mjs resets both LFO phases (DT1 rate 127) per scenario BC p120 = original +4100 frames.
- VERIFIED[oss-firmware/jp8000 Makefile OSS_FAST] flash budget: C may take 1.14x the original code it replaces (236,912 code + 238,022 data bytes); -O2 gives 1.24x, -Os 0.99x but no getter inlining (voice_note_off slower than the original); so -Os except OSS_FAST files BC 2026-12-04 make oss sizes.
- VERIFIED[oss-firmware/jp8000 fntest] the harness stack sits in bank 0x2f and the kernel's counters are relative to the stack bank, so a function that calls sched_unlock needs `mem=0x2f0de4:2:0xff:0xff` BC 2026-12-04 TVA/TVF "did not return".
- VERIFIED[oss-firmware/jp8000 fntest] a function that waits in the kernel (lcd_write_bytes sleeps per byte) crashes fntest (invalid instruction at 0xfffd12); give it the contract `NAME system` and check it with make oss-system, which leaves motion keys out (playback state follows tick timing) BC 2026-12-05 lcd_redraw.
- VERIFIED[oss-firmware/jp8000 boot block] c/boot*.c link only into the boot block (hook.py packs and refuses cross references); the emulator takes no interrupt with CCR.I set, so the updater is checked by make oss-updater (bytes put into the MIDI ring) and its RAM flash routine by check/flashtest.cpp (28F400BX-B model) BC 2026-12-05 0 mismatches.
- VERIFIED[jp8000 panel] engine MIDI out carries the display (F0 7D 01 + 40 DD RAM bytes, lines at 0 and 20, 16 shown), CG RAM (7D 00) and LED latches (7D 06, ours); buttons go in as 7D 02 (je8086devices.h SwitchType), pots as 7D 03 (FaderType, 0-1023); LED latch = jl8000-firmware-oss free/data/ui.py LED_MATRIX row + 8 BC 2026-12-07 probes + tests/panel.test.ts.
- VERIFIED[jp8000 MIDI] notes play like the internal keys (key mode, arp) only on the Remote Control channel (DT1 00 00 00 09); each RQ1 block answers in one DT1 after 210-360 ms, requests for different blocks may overlap (replies come in order, five took 880 ms); the display changes ~110 ms after a button goes down (still held) and data read then is final BC 2026-12-07 offline + live probes, docs/jl8000/src/protocol.test.ts.
- VERIFIED[ls101 build] `make ls101-rom` (pycparser in tmp/venv) and `make ls101-engine` (emsdk clang) rebuild firmware/ls101.bin and engines/ls101_engine.wasm byte-identically; GNU make 3.81 runs simple recipe lines without a shell, so the exported PATH does not pick tmp/venv's python: a recipe that imports venv packages calls tmp/venv/bin/python BC 2026-12-09 tests/ls101/build.test.ts.
- VERIFIED[ls101 sound] tests/ls101/pcm.test.ts requires the engine to render all 285 scored cases bit for bit like the module the Lemus comparison qualified (evidence/ls101-pcm.json); a change that alters them needs a new comparison against Lemus with the original ROM, which this repo does not hold BC 2026-12-09.
- VERIFIED[ls101 naming] own sources say ls101 / LS-101 / original vendor; third-party names stay: Lemus's sh101:: namespace and machines/sh101 path, Joe Britt's SH101.asm BC 2026-12-09 user decision.
- VERIFIED[native/ls101] pow2() is accurate to ~1e-6, all of 1-e^-y for second-long time constants at 96 kHz: one-pole coefficients go through pole() (series for small y); fit envelope laws only with exact coefficients BC 2026-12-11 refit.
