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
- VERIFIED[demo/browser_check.py] needs tmp/venv (playwright); run as PATH="$PWD/tmp/venv/bin:$PATH" BC 2026-12-03 run.
