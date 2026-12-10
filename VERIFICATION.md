# Verification

The two firmware fixtures entered the same fixed MIDI score in a native Linux x86-64 executable and the public Wasm offline API. The comparator checks every interleaved float32 value without alignment, normalization or resampling. The native harness separately repeats the score, removes all MIDI, suppresses note-off and changes the instrument-specific filter cutoff. The detailed receipts are in `tests/oracle/`.

| Port | Reference | Native rate | Stereo frames | Maximum sample error |
|---|---|---:|---:|---:|
| JL8000 Wasm JIT | C++ ESP interpreter | 88,200 Hz | 573,300 | 0 |
| JL8000 desktop-timing Wasm JIT | Stock desktop ESP optimizer | 88,200 Hz | 573,300 | 0 |
| Virus B Wasm JIT | Stock desktop DSP56300 JIT | 46,875 Hz | 304,688 | 0 |

The two JP reference modes produce different PCM on the same ROM. Comparing the cycle-timing JIT directly with the stock desktop optimizer gives a maximum difference of 0.20919657. Matched modes agree across the score, a held note, a cutoff edit and a blank run. The native controls keep ROM, H8, board, MIDI, reset state and render partition constant. The optimizer delays application of changed microcode and skips the interpreter's lossy external-RAM write encoding. Hardware fidelity requires an independently recorded physical unit.

The public demo was exercised in Chromium 158.0.8127.91 with both firmware ZIPs. Its keyboard, score, program/CC, panic, level meter and stereo WAV exporter were exercised. The browser check also turns every knob by key and edits an amp envelope while live. It drives a stand-in MIDI input across channels and switches the test phrase while live. It switches a split between both instruments, then plays it with one. Each layer sounded on its side of C4, and the split WAV stayed below full scale. WAV export rendered 270,212 frames at 48 kHz on each instrument. The separate transport test consumed known stereo pairs across a ring wrap, inserted exactly 254 missing frames and counted two underrun quanta. Timing measurements reflect this Linux execution environment. The 300-second JP test covered one recurring four-note chord workload on Linux. Safari, physical audio interface latency and the full polyphony matrix remain unmeasured.

## Timing

These are observations from headless Chromium on Linux and Node 24.22.3, both using the supplied firmware. With the first release engines, in the 6.5-second native-rate offline trace, the cycle JP JIT ran at 2.28 times real time, the desktop JP JIT at 2.01 times, and Virus B at 1.34 times.

The current engines were timed against those first engines on one Apple M5 Max with Node 26.13.1, in interleaved rounds. Every run hashed its PCM and matched the native digest. The details and each row's rounds and load are in `evidence/offline-speed-m5.json`.

| Score | First release | Current | Speedup |
|---|---:|---:|---:|
| JL8000 cycle JIT | 2,072 ms | 517 ms | 4.0 |
| JL8000 desktop JIT | 2,586 ms | 918 ms | 2.8 |
| Virus B JIT | 3,290 ms | 889 ms | 3.7 |

The JP gain comes from constant coefficients, one function per frame, fewer compiles during boot, event-driven H8 peripherals and the scheduled ERAM transactions described in [the architecture](ARCH.md). Desktop timing reads every coefficient and shift live, so it does not get the constant coefficients. The Virus gain comes from the region compiler. VERIFIED: Each JP row is the best of interleaved rounds (eight for cycle, six for desktop) at a load average of 7 to 10; the medians were 2,248 ms and 542 ms (cycle) and 2,740 ms and 947 ms (desktop). VERIFIED: The Virus row is the best of six interleaved rounds at a load average of 8 to 10; the medians were 3,425 ms and 993 ms. At a load average of about 3 the same comparison measured 3,068 ms and 810 ms, and the previous region compiler took 1,227 ms in those rounds. The JP exports kept their earlier SHA-256 values, so the converter and the JP core produce identical bytes at the output rate. In one live headless Chromium run per instrument on the same machine, neither instrument lost a frame (`evidence/demo-live-m5.json`). That run does not qualify continuous live playback.

The following real AudioContext runs used 48 kHz stereo, a 2,048-frame FIFO and a two-second musical preroll. In the nine-second captures, every stereo pair actually delivered from the ring matched the corresponding offline pair exactly. The instrument clock advances only for delivered audio. The worklet counts every missing frame and zero-fills that part of its output.

| Workload | Output frames | Missing frames | Underrun quanta | Render-graph p99 |
|---|---:|---:|---:|---:|
| JL8000 cycle, 9 s | 432,000 | 768 | 6 | 173 microseconds |
| Virus B, 9 s | 432,000 | 41,472 | 324 | 164 microseconds |
| JL8000 cycle, earlier 300 s chord run | 14,400,128 | 76,160 | 595 | unavailable |

The short-run p99 values measure the enclosing Chromium audio graph by trace, including the capture processor. Its maximum reached 8.108 ms for JP and 6.269 ms for Virus B, exceeding the 2.667 ms quantum on both. The five-minute run used the earlier JP core identified in its receipt. A nine-second JP run on that earlier core had zero underruns. One fresh start therefore cannot qualify continuous live playback. Offline render and DAW freeze render to completion independently of the audio deadline. The workstation, release audio driver, target Mac and physical synth remain untested.

## Toolchain variants

Each variant rebuilt both engines from a copy of `vendor/gearmulator` and ran interleaved against the shipped build on the supported firmware. Every render stayed bit-exact. Positive changes mean the variant was faster. Details are in `evidence/toolchain-m5.json`.

| Variant | Virus B JIT | JL8000 JIT | Kept |
|---|---:|---:|---|
| wasm-opt `-O3` instead of `-O2` at link | −1.0% | +0.8% | no |
| `-mtail-call` (59 and 8 tail calls emitted) | −2.4% | −1.8% | no |
| Emscripten 7.0.0-git | +1.5% | +1.4% | no |
| `-pthread`, shared memory and atomics | −1.1% | −0.7% | no |
| wasm64 (`MEMORY64`), interpreter mode | −15% | −20% | no |

VERIFIED: All differences except wasm64 are within the run-to-run spread of these best-of-five figures. Emscripten 7 is an unreleased Homebrew build and needs a source fix. Wasm64 cannot run either runtime compiler, which emits wasm32 code against the engine memory. VERIFIED: Emscripten 5.0.4 has no OpenMP header; a 7.0.0-git OpenMP probe ran on 18 threads. Neither engine has a parallel loop to give it; the [architecture](ARCH.md) explains the rack's thread-per-instrument model instead.

## Compiler checks

A lower compile threshold makes the region compiler translate more of the firmware than the shipped threshold of 64 runs per PC. VERIFIED: With the threshold rebuilt at 256 and 16, and at the shipped 64, the Virus score stayed bit-exact against the native digest. The run at 256 first failed: `SUB #xx` took its six bits at bit 0, while the interpreter's `TReg56(TWord)` conversion places them at bit 24. The fix and a test for `ADD`, `SUB` and `CMP #xx` are in `tests/virus/regions.test.ts`.

## Firmware checks

`make firmware` unpacks the supported images from `firmware/` (ZIP or raw, matched by SHA-256) into the gitignored `input/`. With them, `make test` renders every control score (score, repeat, silence, held note, cutoff edit) through the offline API for the Virus JIT, the JP JIT and the JP desktop-timing JIT and compares each digest with the native build's. VERIFIED: All 15 renders matched.

`make e2e` then installs the packed library in a clean consumer and plays held notes A2 to A5 at 48 kHz. YIN estimates each fundamental. The Virus's power-on program is transposed down an octave, so the check first sets Transpose to 0 with CC 93. VERIFIED: Every note lay within 7.8 cents of equal temperament. The 48 kHz level stayed within 0.02 dB of the native-rate level and no note clipped. In Chromium, middle C on program 1 then reached the AudioContext destination within 4.5 cents and 0.9 dB of the offline reference on both instruments. Finally an eight-module rack of both instruments held a note with zero underruns at 2.4 to 2.8 cores of summed render time.

The device levels are the upstream ones. The JE-8086 device multiplies the DAC words by its default master volume of 12, while the Virus applies no gain, so a single JP note peaks about 12 dB below a Virus note on the power-on programs. Hardware output levels remain unmeasured.

## Reproduce

Run `make verify` for the ROM-free checks; after `make firmware` it also runs the firmware checks above. Build the matching native harness as described in `native/oracle/README.md`. Then run the following against personal copies of the input files. Save generated PCM and initialized RAM outside the source tree.

```sh
node scripts/qualify.mjs jp8000 "$JP_ROM" "$JP_INTERP_PCM" jit output/jp.json
node scripts/qualify.mjs virus-b "$VIRUS_ROM" "$VIRUS_PCM" jit output/virus.json
python3 demo/browser_check.py --firmware "$JP_ZIP" --firmware "$VIRUS_ZIP"
```

The comparator exits 2 on a tolerance failure. A new ROM or modified source requires a fresh native reference and fresh receipts.

## Libertas Synth

VERIFIED: The 2,048-byte ROM from `native/ls101/controller.c` boots on the unmodified Lemus MCS-48 board. The candidate matched every tested field in 1,896 scan-relative observations and 2,410 additional observations at the next P2 latch after timed panel gestures. Tests compare three DAC values, gate, portamento inhibit, clock reset, the combined lamp mask, and bytes 0a through 7f at their physical addresses. Separate fixed-time samples expose different intra-scan RAM contents and four gate observations. Across 32 keys the largest measured onset error was 0.55 ms and the largest release error was 0.075 ms.

VERIFIED: Of 285 audio cases, 279 met their feature tolerances against the released Lemus ro-mono-101 0.1.7 running the original 80C49. This includes 58 of 60 holdout cases. The four main misses cover one resonant filter spectrum and three dry patches. The two holdout misses are the reed and noise-sweep variations. Both products received matched panel parameters, notes and output rates. The score records pitch in cents, timing in milliseconds, relative level and spectrum errors in dB, modulation excursions and note order. Six cases exceed those bounds. No recording of the original hardware was used in these measurements.

VERIFIED: both comparisons ran on another machine, with Lemus and the original ROM, which this repository does not hold; `make ls101-oracle` reruns the controller comparison where both are present. The engine here is a rebuild of the module the audio comparison qualified: the repository's emsdk clang, the exports renamed and the code of the dropped ROM-less model removed. It renders all 285 scored cases bit for bit like the qualified module (`tests/ls101/pcm.test.ts` against `evidence/ls101-pcm.json`), and `tests/ls101/board.test.ts` replays the original ROM's recorded pin and RAM observations through it.

[Controller results](evidence/ls101-controller.json) · [Timing](evidence/ls101-timing.json) · [Audio results and thresholds](evidence/ls101-lemus-audio.json) · [Qualified PCM](evidence/ls101-pcm.json) · [Build hashes](evidence/ls101-engine.json)
