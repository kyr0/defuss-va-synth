# Episodes

<!-- Newest last. The gate appends FAIL|DONE|FINDING; past 100 entries it trims only its own oldest DONE|FAIL|learned
FINDING (git keeps them). Leads (LESSON, FINDING learn=none) stay until wrap settles them; doctor fails above 30.
Agents append `<UTC ISO> s=<session> LESSON <VAE-DIALECT>` only for a falsified HYPOTHESIS, a dead end, or a root cause.
Session start injects the 3 newest open entries: LESSON, FINDING learn=none, FAIL without a later DONE.
Wrap: EVERY lead becomes a test | .vae/VERIFY.py rule | one MEMORY line with BC, then delete; OR delete BC evidence. -->

2026-12-02T11:53:40Z s=firmware FAIL prose,gitignore,package
2026-12-02T11:58:05Z s=firmware FAIL prose
2026-12-02T12:12:37Z s=firmware DONE fp=0cd9ab07eba1 cov=90.5% paths=AGENTS.md,ARCH.md,Makefile,README.md(+133)
2026-12-02T12:12:37Z s=firmware FINDING native/host/apply.py learn=test: Real JP firmware plus the independent native trace cover cold boot and the first notes.
2026-12-02T12:12:37Z s=firmware FINDING native/virus/patch.py learn=test: Three stereo traces compare every sample against the native Virus B executable.
2026-12-02T12:12:37Z s=firmware FINDING native/esp/apply.py learn=test: The ESP changes have synthetic state tests and full native audio controls in both modes.
2026-12-02T12:12:37Z s=firmware FINDING src/transport/live.ts learn=test: Chromium holds the worklet response and verifies the deadline and independent cancellation for two opens.
2026-12-02T12:12:37Z s=firmware FINDING scripts/check-release.mjs learn=verifier: The release.native-audio rule checks both runtime compilation paths against the exact hosted assets.
2026-12-03T01:30:00Z s=61830ff7 LESSON HYPOTHESIS[virus handler-threaded Wasm blocks beat per-instruction dispatch] falsified BC bit-exact blocks rendered 3950-4016 ms vs 3247 ms; per-instruction translations also gave no gain; gains REQUIRES inline instruction semantics
2026-12-03T12:30:00Z s=61830ff7 LESSON VERIFIED[src/jit/dsp563.ts] regions (24 blocks, locals across calls, budgeted dispatch) beat per-PC blocks 1259 vs 1950 ms; guarding M by value thrashed loops that switch M6, guard by mode BC interleaved A/B 1.69→2.13×
2026-12-03T12:30:00Z s=61830ff7 LESSON VERIFIED[toolchain] wasm-opt -O3, -mtail-call, emcc 7.0.0-git, -pthread stayed within ±2.5% of the shipped build; wasm64 interpreter 15-20% slower and blocks both runtime compilers BC evidence/toolchain-m5.json
2026-12-03T12:51:34Z s=61830ff7 DONE fp=f451ab4f757f cov=99.2% paths=.vscode/settings.json,AGENTS.md,ARCH.md,Makefile(+138)
2026-12-03T12:51:34Z s=61830ff7 FINDING src/jit/dsp563.ts:aguOf|assembleRegion learn=test: tests/virus/regions.test.ts reuses one region across two moduli and rejects linear mode
2026-12-03T12:51:34Z s=61830ff7 FINDING src/jit/dsp563.ts:Block.s1|limited|flushCcr|alu_rnd learn=test: tests/firmware.test.ts: every Virus control digest equals the native build with S1 regions active
2026-12-03T12:51:34Z s=61830ff7 FINDING demo/app.ts:power learn=none: UNKNOWN: no browser fault injection for a partial boot; the error path now closes every opened module
2026-12-03T12:51:34Z s=61830ff7 FINDING scripts/serve.mjs:log|SIGTERM learn=memory: CLI_GIST records make start|status|log|stop; observed clean stop in var/log
2026-12-03T12:51:34Z s=61830ff7 FINDING Makefile:start learn=none: observed two runs appended after the fix
2026-12-03T12:51:34Z s=61830ff7 FINDING .gitignore learn=verifier: .vae/VERIFY.py rule firmware.private
2026-12-03T15:20:00Z s=61830ff7 FINDING src/jit/dsp563.ts:immediateAlu learn=test: tests/virus/regions.test.ts immediate ADD/SUB/CMP #xx at bit 24; found by a threshold-256 render
2026-12-03T15:20:00Z s=61830ff7 FINDING src/jit/dsp563.ts:scan learn=test: tests/virus/regions.test.ts patched code; a one-word variant read P+1 as its extension
2026-12-03T14:27:34Z s=61830ff7 DONE fp=3b92a2c5b880 cov=99.2% paths=.vscode/settings.json,ARCH.md,VERIFICATION.md,demo/app.js(+12)
2026-12-03T14:27:34Z s=61830ff7 FINDING src/jit/dsp563.ts:immediateAlu learn=test: tests/virus/regions.test.ts 'immediate ADD, SUB and CMP #xx' fails on the old operand and passes on the fix
2026-12-03T14:27:34Z s=61830ff7 FINDING src/jit/dsp563.ts:scan word() learn=test: tests/virus/regions.test.ts 'patched code' runs both versions against the reference interpreter
2026-12-03T14:27:34Z s=61830ff7 FINDING src/jit/dsp563.ts:writeMem|lowerRegion learn=none: performance only; correctness unchanged and covered by the firmware digests
2026-12-03T14:27:34Z s=61830ff7 FINDING tmp/probe rebuilds learn=memory: .vae/MEMORY.md [tmp/probe] line
2026-12-03T16:45:00Z s=61830ff7 FINDING tests/esp/oracle.cpp:chip_set learn=test: seeds 24-bit IRAM/GRAM (reachable states); the compiler drops the operand se<24> since every writer stores 24-bit values
2026-12-03T16:07:20Z s=61830ff7 DONE fp=7e84e3699f84 cov=97.8% paths=.vscode/settings.json,ARCH.md,Makefile,VERIFICATION.md(+23)
2026-12-03T16:07:20Z s=61830ff7 FINDING src/jit/dsp563.ts:createDspJit realtime + wasm-jit.inc:wasmCompileBlock learn=test: demo/browser_check.py rack asserts zero underruns while held (make e2e)
2026-12-03T16:07:20Z s=61830ff7 FINDING tests/esp/oracle.cpp:chip_set learn=test: tests/core.test.ts and tests/esp/differential.mjs compare against the interpreter on reachable seeds
2026-12-03T16:07:20Z s=61830ff7 FINDING tests/esp/chip/oracle.wasm learn=memory: .vae/MEMORY.md [tests/esp/chip] line
2026-12-03T16:17:46Z s=61830ff7 FAIL tests.e2e.1
2026-12-03T16:26:55Z s=61830ff7 FAIL tests.e2e.1
2026-12-03T16:43:46Z s=9f4de30b FAIL tests.e2e.1
2026-12-03T16:54:22Z s=9f4de30b FAIL tests.e2e.1
2026-12-03T17:04:48Z s=9f4de30b DONE fp=33426a8e954d cov=98.0% paths=ARCH.md,Makefile,README.md,VERIFICATION.md(+33)
2026-12-03T17:04:48Z s=9f4de30b FINDING demo/app.ts:envelope-change handler learn=none: code-path defect; no browser observation of a rounded neighbour value, so no regression test
2026-12-03T17:04:48Z s=9f4de30b FINDING demo/app.ts:showProgram learn=none: no e2e drag-preview fault injection; logic covered by reading and the program-button e2e
2026-12-03T17:04:48Z s=9f4de30b FINDING demo/app.ts:power learn=memory: engine timing fact recorded for later work; a live test would need a power cycle with edited envelopes
2026-12-03T17:04:48Z s=9f4de30b FINDING demo/app.ts:send learn=none: no mixed-rack envelope-edit e2e; consistency with edits() checked by reading
2026-12-03T17:04:48Z s=9f4de30b FINDING demo/browser_check.py:split learn=test: e2e covers every new component
2026-12-03T17:04:48Z s=9f4de30b FINDING ARCH.md:69 B01/P07 learn=none: doc fix
2026-12-03T17:04:48Z s=9f4de30b FINDING ARCH.md:71 B04 learn=none: doc fix
2026-12-03T17:04:48Z s=9f4de30b FINDING ARCH.md:67 B01 + demo/presets.ts:readPrograms learn=none: doc fix
2026-12-03T17:04:48Z s=9f4de30b FINDING VERIFICATION.md:13 P09/B09 learn=none: doc fix
2026-12-03T17:04:48Z s=9f4de30b FINDING src/jit/*, tests/*, types/*, evidence/*, engines/osirus_engine.mjs learn=none: cross-session ownership; reviewed by the engine session's gate
2026-12-03T17:04:48Z s=9f4de30b FINDING demo/browser_check.py:instrument learn=test: the e2e itself enforces the reference conditions; a reordering regression fails its pitch/level assertion
2026-12-03T17:08:03Z s=61830ff7 DONE fp=f19d57d35061 cov=98.0% paths=.vscode/settings.json,ARCH.md,Makefile,README.md(+13)
2026-12-03T17:08:03Z s=61830ff7 FINDING Makefile:PATH + setup learn=memory: .vae/MEMORY.md [demo/browser_check.py] line
2026-12-03T17:08:03Z s=61830ff7 FINDING demo/app.ts:masterGain learn=test: demo/browser_check.py rack asserts 0 < peak < 1
2026-12-03T17:08:03Z s=61830ff7 FINDING demo/app.ts:power edits learn=memory: .vae/MEMORY.md [engines] line; no browser-observable signal short of an envelope render, so no e2e assertion
2026-12-03T17:08:03Z s=61830ff7 FINDING demo/app.ts:envelope-change → send learn=none: Deterministic code path; the e2e rack does not drag envelopes in a mixed rack.
2026-12-03T17:08:03Z s=61830ff7 FINDING demo/browser_check.py:split learn=test: make e2e covers #model-2
2026-12-03T17:11:04Z s=61830ff7 DONE fp=52a3f4ee710f cov=98.0% paths=.vscode/settings.json,ARCH.md,README.md,VERIFICATION.md(+12)
2026-12-03T17:22:12Z s=61830ff7 DONE fp=a30bdf96c215 cov=98.0% paths=.vscode/settings.json,ARCH.md,README.md,VERIFICATION.md(+12)
2026-12-03T17:22:12Z s=61830ff7 FINDING demo/app.ts:state + restart learn=test: demo/browser_check.py split() switches to Single and back while live and waits for 1, then 2 rack modules
2026-12-03T17:22:12Z s=61830ff7 FINDING demo/index.html + demo/app.ts:fillPrograms learn=test: demo/browser_check.py instrument() selects program 3 before power-on, checks its name from the image and steps back with the caret buttons
2026-12-03T17:27:26Z s=9f4de30b DONE fp=a76f527cf506 cov=98.0% paths=ARCH.md,Makefile,README.md,VERIFICATION.md(+33)
2026-12-03T17:27:26Z s=9f4de30b FINDING demo/app.ts:masterGain learn=none: comment-only fix; no mechanical check for stale prose in code comments
2026-12-03T17:29:55Z s=61830ff7 DONE fp=f876947ae05b cov=98.0% paths=.vscode/settings.json,ARCH.md,README.md,VERIFICATION.md(+12)
2026-12-03T17:51:50Z s=61830ff7 DONE fp=0c7c47a730f1 cov=98.1% paths=.vscode/settings.json,ARCH.md,README.md,VERIFICATION.md(+12)
2026-12-03T17:51:50Z s=61830ff7 FINDING demo/app.ts:state song picker learn=none: UI-state race with no deterministic browser trigger short of timing; the boot window is seconds long.
2026-12-03T17:59:46Z s=9f4de30b DONE fp=8fbd888677f6 cov=98.1% paths=ARCH.md,Makefile,README.md,VERIFICATION.md(+33)
2026-12-03T17:59:46Z s=9f4de30b FINDING demo/score.ts:songs polar-signal presets.jp8000.lead learn=test: demo/score.test.ts 'every JP-8000 split lead is polyphonic' reads each song's JP lead mono flag from the image (skipped without it)
2026-12-03T18:09:01Z s=61830ff7 DONE fp=68be7be3ef23 cov=98.1% paths=.vscode/settings.json,ARCH.md,README.md,VERIFICATION.md(+12)
2026-12-03T18:09:01Z s=61830ff7 FINDING demo/score.ts:songs presets virus-b learn=memory: the audition method is documented in ARCH.md and the score.ts comment; preset choice is taste, so no test pins it
2026-12-03T18:09:01Z s=61830ff7 FINDING demo/index.html + demo/app.ts:changeMode learn=test: demo/browser_check.py baseline asserts Split checked, bass steps visible and C3–C5; instrument() switches to Single and asserts C4–C6
2026-12-03T18:14:38Z s=9f4de30b DONE fp=9e0b1ac979de cov=98.1% paths=ARCH.md,Makefile,README.md,VERIFICATION.md(+33)
2026-12-03T18:14:38Z s=9f4de30b FINDING demo/score.ts:score shift learn=test: demo/score.test.ts asserts shifted keys <= 127 for every song, preset and part
2026-12-03T18:17:26Z s=61830ff7 DONE fp=19bac72d8913 cov=98.1% paths=.vscode/settings.json,ARCH.md,README.md,VERIFICATION.md(+12)
2026-12-03T19:08:35Z s=61830ff7 DONE fp=e302ac023f01 cov=98.1% paths=.vscode/settings.json,ARCH.md,README.md,VERIFICATION.md(+12)
2026-12-03T19:08:35Z s=61830ff7 FINDING demo/score.ts:songs presets (levels) learn=memory: ARCH.md and the Preset comment state the fresh-engine method
2026-12-03T19:11:32Z s=9f4de30b DONE fp=b87f73cdf1a6 cov=98.1% paths=ARCH.md,Makefile,README.md,VERIFICATION.md(+33)
2026-12-03T19:11:32Z s=9f4de30b FINDING demo/score.ts:songs mountain-king presets['virus-b'] learn=none: isolation observed by probe; existing release receipts already pin per-session determinism
