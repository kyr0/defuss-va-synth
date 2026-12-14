# Episodes

<!-- Newest last. The gate appends FAIL|DONE|FINDING; past 100 entries it trims only its own oldest DONE|FAIL|learned
FINDING (git keeps them). Leads (LESSON, FINDING learn=none) stay until wrap settles them; doctor fails above 30.
Agents append `<UTC ISO> s=<session> LESSON <VAE-DIALECT>` only for a falsified HYPOTHESIS, a dead end, or a root cause.
Session start injects the 3 newest open entries: LESSON, FINDING learn=none, FAIL without a later DONE.
Wrap: EVERY lead becomes a test | .vae/VERIFY.py rule | one MEMORY line with BC, then delete; OR delete BC evidence. -->

2026-12-03T01:30:00Z s=61830ff7 LESSON HYPOTHESIS[virus handler-threaded Wasm blocks beat per-instruction dispatch] falsified BC bit-exact blocks rendered 3950-4016 ms vs 3247 ms; per-instruction translations also gave no gain; gains REQUIRES inline instruction semantics
2026-12-03T12:30:00Z s=61830ff7 LESSON VERIFIED[src/jit/dsp563.ts] regions (24 blocks, locals across calls, budgeted dispatch) beat per-PC blocks 1259 vs 1950 ms; guarding M by value thrashed loops that switch M6, guard by mode BC interleaved A/B 1.69→2.13×
2026-12-03T12:30:00Z s=61830ff7 LESSON VERIFIED[toolchain] wasm-opt -O3, -mtail-call, emcc 7.0.0-git, -pthread stayed within ±2.5% of the shipped build; wasm64 interpreter 15-20% slower and blocks both runtime compilers BC evidence/toolchain-m5.json
2026-12-03T12:51:34Z s=61830ff7 FINDING demo/app.ts:power learn=none: UNKNOWN: no browser fault injection for a partial boot; the error path now closes every opened module
2026-12-03T12:51:34Z s=61830ff7 FINDING Makefile:start learn=none: observed two runs appended after the fix
2026-12-03T14:27:34Z s=61830ff7 FINDING src/jit/dsp563.ts:writeMem|lowerRegion learn=none: performance only; correctness unchanged and covered by the firmware digests
2026-12-03T17:04:48Z s=9f4de30b FINDING demo/app.ts:envelope-change handler learn=none: code-path defect; no browser observation of a rounded neighbour value, so no regression test
2026-12-03T17:04:48Z s=9f4de30b FINDING demo/app.ts:showProgram learn=none: no e2e drag-preview fault injection; logic covered by reading and the program-button e2e
2026-12-03T17:04:48Z s=9f4de30b FINDING demo/app.ts:send learn=none: no mixed-rack envelope-edit e2e; consistency with edits() checked by reading
2026-12-03T17:04:48Z s=9f4de30b FINDING ARCH.md:69 B01/P07 learn=none: doc fix
2026-12-03T17:04:48Z s=9f4de30b FINDING ARCH.md:71 B04 learn=none: doc fix
2026-12-03T17:04:48Z s=9f4de30b FINDING ARCH.md:67 B01 + demo/presets.ts:readPrograms learn=none: doc fix
2026-12-03T17:04:48Z s=9f4de30b FINDING VERIFICATION.md:13 P09/B09 learn=none: doc fix
2026-12-03T17:04:48Z s=9f4de30b FINDING src/jit/*, tests/*, types/*, evidence/*, engines/osirus_engine.mjs learn=none: cross-session ownership; reviewed by the engine session's gate
2026-12-03T17:08:03Z s=61830ff7 FINDING demo/app.ts:envelope-change → send learn=none: Deterministic code path; the e2e rack does not drag envelopes in a mixed rack.
2026-12-03T17:27:26Z s=9f4de30b FINDING demo/app.ts:masterGain learn=none: comment-only fix; no mechanical check for stale prose in code comments
2026-12-03T17:51:50Z s=61830ff7 FINDING demo/app.ts:state song picker learn=none: UI-state race with no deterministic browser trigger short of timing; the boot window is seconds long.
2026-12-03T19:11:32Z s=9f4de30b FINDING demo/score.ts:songs mountain-king presets['virus-b'] learn=none: isolation observed by probe; existing release receipts already pin per-session determinism
2026-12-04T10:05:00Z s=fa820b97 LESSON HYPOTHESIS[JP-8000 firmware reads its own code as a noise table] falsified BC probe flag 32: 0 of 115,995 data-read ROM bytes lie inside an instruction
2026-12-04T10:20:00Z s=fa820b97 LESSON VERIFIED[oss-firmware/jp8000 relocation] shifting 0x1000-0x30f4 by 2 kept traced flow and ROM reads but program 51 rendered at 7.9 dB SNR; 9 differing RAM bytes held code addresses BC shift2 renders + SRAM diff; root cause UNKNOWN
2026-12-04T10:32:37Z s=fa820b97 FINDING oss-firmware/jp8000/disasm.py:disassemble learn=none: no misaligned entry exists in symbols.txt; the check raises with the address
2026-12-04T10:32:37Z s=fa820b97 FINDING oss-firmware/jp8000/Makefile:audio learn=none: recipe clears the render dirs and waits on each pid; make audio ran 26/26 identical afterwards
2026-12-04T10:32:37Z s=fa820b97 FINDING Makefile:re-jp8000 learn=none: explicit trace list and per-pid wait; make re-jp8000 reproduced symbols.txt byte for byte
2026-12-04T10:32:37Z s=fa820b97 FINDING re/jp8000/export-symbols.py:esp_runs learn=none: no v1.05 run reaches 0x60000; export output unchanged
2026-12-04T10:32:37Z s=fa820b97 FINDING oss-firmware/jp8000/disasm.py:data labels learn=none: immediates are named only when they equal a code label; byte-exact rebuild unchanged
2026-12-04T10:32:37Z s=fa820b97 FINDING oss-firmware/jp8000/compare.py:docstring learn=none: doc fix with measurement
2026-12-04T13:10:00Z s=fa820b97 LESSON VERIFIED[sub-agent briefs] one shared --workdir in a brief lets only the first agent register (vae.py swarm CONFLICT); give every unit its own workdir BC 8 agents, 7 refused
2026-12-04T13:12:00Z s=fa820b97 LESSON VERIFIED[oss-firmware/jp8000/disasm.py] promoting every code address found in data to a function split switches into one function per case; jump-table words are cases, not function pointers BC 88 case blocks became functions

2026-12-04T11:41:01Z s=fa820b97 FINDING oss-firmware/jp8000/disasm.py:disassemble segment start learn=none: fixed by starting a code segment whenever code follows data; the v1.05 rebuild stays byte-identical, no smaller reproduction yet
2026-12-04T11:41:01Z s=fa820b97 FINDING oss-firmware/jp8000/disasm.py:layout_files learn=none: removed
2026-12-04T11:41:01Z s=fa820b97 FINDING re/jp8000/facts.py:main learn=none: trace:NAME tokens and an explicit TRACES list; facts.txt regenerated by make re-jp8000
2026-12-04T11:41:01Z s=fa820b97 FINDING re/jp8000/facts.py:premise check learn=none: only jsr/bsr/trapa with the flag count as calls
2026-12-04T11:41:01Z s=fa820b97 FINDING oss-firmware/jp8000/README.md learn=none: rewritten with the module tree and recomputed numbers; prose check passes
2026-12-04T11:41:01Z s=fa820b97 FINDING oss-firmware/jp8000/disasm.py:disassemble notes learn=none: rendered as a label comment now; notes.txt is normalized after each merge, no test yet
2026-12-04T11:41:01Z s=fa820b97 FINDING oss-firmware/jp8000/notes.txt:0x00fcba task8_main learn=none: note corrected from the listed stores
2026-12-04T11:56:30Z s=fa820b97 FINDING re/jp8000/export-symbols.py:traced_entries learn=none: the check now requires every listed instruction at its listed length; two pipeline runs gave identical symbols.txt and facts.txt, and the rebuild stays byte-ide
2026-12-04T12:47:45Z s=fa820b97 FINDING oss-firmware/jp8000/docs/ARCH.md:Limits B01 learn=none: rewritten from facts.txt
2026-12-04T12:47:45Z s=fa820b97 FINDING oss-firmware/jp8000/docs/ARCH.md:How a note travels B01 learn=none: narrowed to the stated behaviour of task 2, sound_post, voice_note_start and apply_param_change
2026-12-04T12:47:45Z s=fa820b97 FINDING re/jp8000/trace.ts:midiOut learn=none: capped at the newest MiB; growth rate per scenario not measured, so no test
2026-12-04T12:53:08Z s=fa820b97 FINDING oss-firmware/jp8000/docs/BUGS.md:table B01 learn=none: cells narrowed to the measured facts
2026-12-04T12:53:08Z s=fa820b97 FINDING oss-firmware/jp8000/docs/BUGS.md:overflow section B01 learn=none: page says from F9 up, checked against 0x568a-0x5694
2026-12-04T13:10:54Z s=fa820b97 FINDING re/jp8000/probe-build.py:PATCHES gearmulator_wasm_api.cpp learn=none: the probe copy now passes F8-FF as one-byte events; after make re-jp8000 midi_get_clock runs on realtime-clock and realtime-start-stop; vendor and shipped engin
2026-12-04T13:10:54Z s=fa820b97 FINDING oss-firmware/jp8000/notes.txt:0x004590 task_suspend_raw, 0x035dac test_a_selfcheck learn=none: descriptions corrected from the cited instructions
2026-12-04T13:10:54Z s=fa820b97 FINDING re/jp8000/README.md:48-52, oss-firmware/jp8000/README.md:109 learn=none: recomputed from h8map, crosscheck.py, the trace flags (bit 1 starts, bit 32 data reads) and facts.py
- [shell] zsh does not word-split unquoted variables: `set -- $spec` passed one argument and `wait $pids` returned at once while renders still ran (compare read partial files); loop over parallel jobs in a /bin/sh script or make recipe, or use plain `wait` (2026-12-04).
2026-12-04T14:26:43Z s=fa820b97 FINDING oss-firmware/jp8000/c/fw.h:FW_ENTRY, c/fw.c:fw_call learn=none: .pushsection/.popsection now; no miscompile was observed, so no test reproduces it
2026-12-04T14:26:43Z s=fa820b97 FINDING oss-firmware/jp8000/check/fntest.cpp:input fields learn=none: span 0 now draws the full range; no contract uses er fields yet
2026-12-04T14:26:43Z s=fa820b97 FINDING oss-firmware/jp8000/check/fntest.cpp:memory compare learn=none: flash is now checked per run against its own image (writes only); RAM and on-chip registers are compared between versions
2026-12-04T14:26:43Z s=fa820b97 FINDING oss-firmware/jp8000/c/contracts.txt:param_desc_* learn=none: the contract domain is the firmware's parameter indices 0-0x151 (param_desc_table has 0x152 entries); documented in contracts.txt and the README
2026-12-04T14:26:43Z s=fa820b97 FINDING oss-firmware/jp8000/toolchain/Dockerfile:FROM learn=none: pinned by digest sha256:e67eeead...; binutils and GCC by sha256 of the release tarballs
2026-12-04T14:26:43Z s=fa820b97 FINDING oss-firmware/jp8000/Makefile:render_and_compare learn=none: a make macro whose name argument is a literal at every call site
2026-12-04T14:26:43Z s=fa820b97 FINDING oss-firmware/jp8000/Makefile:oss, oss-check, oss-audio, takes learn=none: running them in CI needs Docker, emsdk, the probe engine and ~15 minutes of renders; left to the human
2026-12-04T15:13:04Z s=fa820b97 FINDING oss-firmware/jp8000/c/contracts.txt:param_desc_* learn=none: the contract's free= field names them with the call-site evidence; fntest still checks every other register; a mechanical liveness check is not written yet
2026-12-04T15:13:04Z s=fa820b97 FINDING chat claim: boot block stays Roland's learn=none: README now states the OSS firmware covers the boot block and how the original updater can install it
2026-12-04T16:08:30Z s=fa820b97 FINDING oss-firmware/jp8000/check/fntest.cpp:call (mem= fills) learn=none: fills now follow the clearing; a unit test would need the emsdk-built harness, so the code comment records the order
2026-12-04T16:08:30Z s=fa820b97 FINDING oss-firmware/jp8000/abi.py:solve_forward (rte), transfer (scheduler, trapa) learn=none: rte counts as a return; a branch to the scheduler returns with er2-er6 restored (switch path pushes er2-er6, VERIFIED by code at 0x452e); trapa calls its vector
2026-12-04T16:08:30Z s=fa820b97 FINDING oss-firmware/jp8000/abi.py:effect (orc/andc/xorc, stc) learn=none: only the flags the mask names change; stc copies the interrupt mask only; flags_out fell to 0
2026-12-04T16:08:30Z s=fa820b97 FINDING oss-firmware/jp8000/abi.py:solve_backward (address_taken) learn=none: observed table calls read nothing (156) or r0l (43); the fallback is r0l, documented in the docstring
2026-12-05T21:21:51Z s=fa820b97 FINDING src/transport/live.ts:82 VaSynth.open -> src/transport/worker.ts:69 start learn=none: A committed browser test needs an image outside the supported hash list, which exists only locally (gitignored input/); the passthrough is a single boolean whos
2026-12-06T14:17:22Z s=fa820b97 FINDING firmware/README.md:3 B01 learn=none: Provenance of the image belongs to jp8000-firmware-oss, whose gate compared only same-address runs; its session is adding an any-address check. Publishing the i
2026-12-06T14:17:22Z s=fa820b97 FINDING demo/best-of.ts:5 and scripts/best-of.mjs:6 learn=none: A one-off doc figure; the JSON's size changes with the best-of selection, so a test pinning it would pin a value that worked once.
2026-12-06T23:40:47Z s=fa820b97 FINDING docs/jl8000/src/main.ts:42 paintLeds learn=none: Covered by browser_check.py reading LED states after power-on; no separate rule.
2026-12-06T23:40:47Z s=fa820b97 FINDING docs/jl8000/src/main.ts:111 scheduleSync learn=none: A timer that idles harmlessly has no observable output a test could pin without a fake clock.
2026-12-06T23:40:47Z s=fa820b97 FINDING docs/jl8000/src/main.ts:90 dragging learn=none: Headless Chromium cannot produce a native pointercancel on a range input.
2026-12-06T23:40:47Z s=fa820b97 FINDING docs/jl8000/src/main.ts:19 esc learn=none: Structure cleanup.
2026-12-06T23:40:47Z s=fa820b97 FINDING ARCH.md:95 evidence/clean-engine-build.json learn=none: check-release compares the receipts with engines/, not this record; a rule would need a full clean build per gate.
2026-12-07T00:05:55Z s=fa820b97 FINDING docs/jl8000/src/main.ts:231 midi-channel change learn=none: The stand-in MIDI access has one fixed input; unplugging is not modeled.
2026-12-07T17:11:25Z s=fa820b97 FINDING scripts/best-of-takes.py:26 chosen learn=none: The script validates its input when it starts; a test would need a jp8000-firmware-oss checkout, which the test run does not have.
2026-12-07T17:11:25Z s=fa820b97 FINDING firmware/README.md:15 B01 learn=none: A path in another repository; nothing here reads it.
2026-12-07T17:47:23Z s=fa820b97 FINDING docs/jl8000/src/state.ts:43 status learn=none: A copy change; browser_check.py still drives power-on and reads the status the boot sets.
2026-12-08T23:40:47Z s=fa820b97 FINDING docs/coi.js (was docs/jl8000/coi.js) learn=none: make start sends COOP and COEP itself, so no local check exercises the worker; the file keeps its HYPOTHESIS and falsifier.
2026-12-09T16:31:50Z s=61830ff7 FINDING scripts/best-of-takes.py:27 learn=none: a one-off text artifact of a scripted rename; no rule can tell a garbled comment from a correct one
2026-12-09T16:31:50Z s=61830ff7 FINDING docs/vaccine_b/src/engine.ts:VaccineB.close learn=none: VaccineB needs the live AudioWorklet transport, which unit tests do not open; browser_check.py does not power off during a bank read
2026-12-09T17:28:40Z s=fa820b97 FINDING docs/lt8000/src/main.ts:42 paintLeds learn=none: Covered by browser_check.py reading LED states after power-on; no separate rule.
2026-12-09T17:28:40Z s=fa820b97 FINDING docs/lt8000/src/main.ts:111 scheduleSync learn=none: A timer that idles harmlessly has no observable output a test could pin without a fake clock.
2026-12-09T17:28:40Z s=fa820b97 FINDING docs/lt8000/src/main.ts:90 dragging learn=none: Headless Chromium cannot produce a native pointercancel on a range input.
2026-12-09T17:28:40Z s=fa820b97 FINDING docs/lt8000/src/main.ts:19 esc learn=none: Structure cleanup.
2026-12-09T17:28:40Z s=fa820b97 FINDING docs/lt8000/src/main.ts:231 midi-channel change learn=none: The stand-in MIDI access has one fixed input; unplugging is not modeled.
2026-12-09T17:28:40Z s=fa820b97 FINDING docs/lt8000/src/state.ts:43 status learn=none: A copy change; browser_check.py still drives power-on and reads the status the boot sets.
2026-12-09T17:28:40Z s=fa820b97 FINDING docs/coi.js (was docs/lt8000/coi.js) learn=none: make start sends COOP and COEP itself, so no local check exercises the worker; the file keeps its HYPOTHESIS and falsifier.
2026-12-09T17:59:55Z s=fa820b97 FINDING docs/jl8000/src/lcd.ts LcdColors learn=none: Colours are a look, checked by eye; both browser checks read the display text, not its colours.
2026-12-09T18:25:54Z s=fa820b97 FINDING jp8000-firmware-oss -> jl8000-firmware-oss (24 files) learn=none: A one-off rename; no rule can tell a stale project name in prose from a deliberate historical mention.
2026-12-09T20:19:41Z s=61830ff7 FINDING docs/jl8000/README.md:31 P (precision) learn=none: A wording imprecision in a page; no rule kind can check a timing sentence against the reply order.
2026-12-10T00:17:53Z s=61830ff7 FINDING docs/ls101/README.md:Package API learn=none: A documentation error from the variant; no rule kind checks prose against the built file list.
2026-12-10T00:17:53Z s=61830ff7 FINDING ARCH.md:3 learn=none: Merge artifact in prose.
2026-12-10T00:17:53Z s=61830ff7 FINDING README.md:7 P learn=none: Prose precision.
2026-12-10T00:17:53Z s=61830ff7 FINDING native/ls101/README.md:Reference R03 learn=none: Prose precondition.
2026-12-11T01:18:22Z s=f3514ecd FINDING scripts/e2e.py:LA303_ORIGINAL_ROM learn=none: A config contract, validated at the start of e2e; no test pins an env value.
2026-12-11T01:18:22Z s=f3514ecd FINDING src/la303/protocol.ts:Command learn=none: Type-level; tsc --noEmit covers it.
2026-12-11T01:18:22Z s=f3514ecd FINDING docs/la303/src/audio.ts:poll learn=none: UNKNOWN how to induce a render-worker failure in Chromium without mocks, so no test.
2026-12-11T01:18:22Z s=f3514ecd FINDING tests/la303/reference/render.mjs learn=none: Dead code removal; make la303-audio re-ran with equal results.
2026-12-11T01:18:22Z s=f3514ecd FINDING tests/la303/reference/board.cpp + native/la303/analysis/observe.cpp learn=none: Not changed: the comparison applies 0.3 to both ROMs alike, engine.cpp must stay byte-identical to the qualified WASM, and merging the hosts would re-measure ev
2026-12-11T01:18:22Z s=f3514ecd FINDING package.json:test learn=none: Local untracked folders only; observed directly.
2026-12-11T01:18:22Z s=f3514ecd FINDING VERIFICATION.md:22-23 B02/P08 learn=none: Prose against evidence/la303-controller.json.
2026-12-11T01:18:22Z s=f3514ecd FINDING VERIFICATION.md:41 L03 learn=none: Prose against evidence/la303-preset-cycles.json.
2026-12-11T01:18:22Z s=f3514ecd FINDING VERIFICATION.md:39 B02 learn=none: evidence primaryPins384k.cases['external-0.25ms'].
2026-12-11T01:18:22Z s=f3514ecd FINDING native/la303/engine/README.md:3 L03 learn=none: Prose.
2026-12-11T01:18:22Z s=f3514ecd FINDING tests/la303/reference/README.md:6 R03 learn=none: Prose.
2026-12-11T01:18:22Z s=f3514ecd FINDING tests/la303/hardware/README.md:22 B02 learn=none: Prose against evidence/la303-hardware.json.
2026-12-11T01:18:22Z s=f3514ecd FINDING ARCH.md:24 R01 learn=none: Prose against evidence/la303-oracle-controls.json.
2026-12-11T01:18:22Z s=f3514ecd FINDING README.md:7,11 + docs/la303/README.md:17 + analysis/README.md + firmware/README.md P01/P08 learn=none: Prose.
2026-12-11T01:18:22Z s=f3514ecd FINDING native/la303/analysis/README.md:11,70 B01 learn=none: vae.py prose B01.
2026-12-11T01:18:22Z s=f3514ecd FINDING VERIFICATION.md:37 B03 learn=none: evidence/la303-hardware.json acidvoice takes.
2026-12-11T01:18:22Z s=f3514ecd FINDING native/la303/*/README.md R03/A01 learn=none: Prose; every command exists.
2026-12-11T01:18:22Z s=f3514ecd FINDING native/la303/romtools/README.md + analysis/README.md T07 learn=none: Prose.
2026-12-11T01:18:22Z s=f3514ecd FINDING Makefile:ALIVE learn=none: Observed with lsof; make status now says the pid is dead or serves another checkout. A test would need a second checkout's live server.
2026-12-11T01:18:22Z s=f3514ecd FINDING docs/index.html + README.md + VERIFICATION.md + docs/ls101 + firmware/README.md learn=none: Naming decision by the user.
2026-12-11T01:18:22Z s=f3514ecd FINDING docs/ls101/browser_check.py:157 learn=none: Whether a quick Legato click inside LOAD can enter a step when the host lags; falsifier: run docs/ls101/browser_check.py under a synthetic CPU load until it rep
2026-12-11T18:21:51Z s=f3514ecd FINDING evidence/la303-engine.json (supplied archive) learn=none: Release check output.
2026-12-11T23:23:41Z s=f3514ecd FINDING VERIFICATION.md:LS-101 patches learn=none: LFO start phase is an artifact of when each engine starts; matching it would tune to the test.
2026-12-11T23:23:41Z s=f3514ecd FINDING Makefile:start/status learn=none: Observed: make status prints docs=http://127.0.0.1:4173/docs/.
2026-12-11T23:23:41Z s=f3514ecd FINDING README.md + VERIFICATION.md + docs/la303 + docs/index.html learn=none: Naming.
2026-12-11T23:23:41Z s=f3514ecd FINDING ARCH.md:LS-101 learn=none: Prose.
2026-12-12T01:14:14Z s=f3514ecd FINDING native/la303/firmware/controller.c (no change) learn=none: The probe used the original ROM locally; it is not redistributable, so the oracle fixtures remain the binding check.
2026-12-12T01:14:14Z s=f3514ecd FINDING docs/jl8000/src/controls.tsx:Pot learn=none: Additive optional props.
2026-12-12T01:14:14Z s=f3514ecd FINDING docs/la303/README.md + README.md + Guide learn=none: Prose.
2026-12-12T01:14:14Z s=f3514ecd FINDING docs/la303/src/main.tsx:note + contacts.ts learn=none: Velocity >= 100 is accent in vendor/lemus-tb303/midi.h (kAccentVelocity).
2026-12-12T02:01:06Z s=f3514ecd FINDING docs/jl8000/src/main.tsx (volume) learn=none: Same root cause as the Vaccine B volume; the JL8000 check keeps its volume test.
2026-12-14T01:32:52Z s=f3514ecd FINDING docs/jl8000/browser_check.py:195 learn=none: host-dependent timing; 0.5 s, the regression it guards, still fails
