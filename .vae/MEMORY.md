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
- VERIFIED[src/jit/dsp563.ts] region entry guards: wrong SR mode/S1 → -1 (recompile ≤8×); hot DSP loops run with S1 set and switch M6 between modulus values, so guards must be per mode, not per value BC 2026-12-03 probe build.
- VERIFIED[firmware] the Virus power-on program is transposed -12 (CC93=64 → 0); JP program 1 (PC 0) sounds an octave below MIDI pitch BC 2026-12-03 YIN on input/*.bin.
- VERIFIED[demo/browser_check.py] Playwright lives in tmp/venv (`make setup`); the Makefile puts tmp/venv/bin first on PATH, so call it via make or that PATH BC 2026-12-03 gate hook ran make e2e without it.
- VERIFIED[virus firmware] code is patched at run time (a9f, 2af0b jses<->nop; e3c, e20 jmp targets; d9b move #imm); dsp563.ts learns versions per address BC 2026-12-03 P-word probe + learned list.
- VERIFIED[src/jit/dsp563.ts] lowering wasm-jit.inc's compile threshold (run.count >= 64) to 16 or 256 is a differential test: 256 exposed SUB #xx at bit 0 (interpreter: bit 24) BC 2026-12-03 digest mismatch.
- VERIFIED[tmp/probe] rsync -a from vendor restores old mtimes and links stale probe objects; use rsync -r --checksum, copy synthLib/buildconfig.h and touch the sources BC 2026-12-03 wasm-ld undefined va_probe_*.
- VERIFIED[src/jit/esp.ts] JP generated code is instruction-bound; ablate in a harness (capture segment modules, call via a Wasm dispatcher) before A/B: V8 already drops unused pure ops but never unused loads BC 2026-12-03 codegen runs.
- VERIFIED[tests/esp/chip] oracle.wasm is prebuilt from tests/esp/oracle.cpp + vendor esp.hpp; rebuild with `sh tests/esp/build-oracle.sh vendor/gearmulator tests/esp/chip` after any esp.hpp change BC 2026-12-03 stale desc.
- VERIFIED[firmware] program change N selects JP-8000 patch-table entry N (0xa0-byte records from "Spit'n Slide Bs ") and Virus B bank A single N (0x50000+N*256); amp edits: JP DT1 01 00 40 36-39, Virus CC 59-61/63 BC offline renders 2026-12-03 (demo/presets.ts).
- VERIFIED[engines] the JP-8000 answers a note 96 ms late 1 s after a program change and within 4 ms from 1.37 s; the Virus B drops an edit in the program change's frame and applies one 480 frames later BC offline probes 2026-12-03.
