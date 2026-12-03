# Verification

The two firmware fixtures entered the same fixed MIDI score in a native Linux x86-64 executable and the public Wasm offline API. The comparator checks every interleaved float32 value without alignment, normalization or resampling. The native harness separately repeats the score, removes all MIDI, suppresses note-off and changes the instrument-specific filter cutoff. The detailed receipts are in `tests/oracle/`.

| Port | Reference | Native rate | Stereo frames | Maximum sample error |
|---|---|---:|---:|---:|
| JP-8000 Wasm JIT | C++ ESP interpreter | 88,200 Hz | 573,300 | 0 |
| JP-8000 desktop-timing Wasm JIT | Stock desktop ESP optimizer | 88,200 Hz | 573,300 | 0 |
| Virus B Wasm JIT | Stock desktop DSP56300 JIT | 46,875 Hz | 304,688 | 0 |

The two JP reference modes produce different PCM on the same ROM. Comparing the cycle-timing JIT directly with the stock desktop optimizer gives a maximum difference of 0.20919657. Matched modes agree across the score, a held note, a cutoff edit and a blank run. The native controls keep ROM, H8, board, MIDI, reset state and render partition constant. The optimizer delays application of changed microcode and skips the interpreter's lossy external-RAM write encoding. Hardware fidelity requires an independently recorded physical unit.

The public demo was exercised in Chromium 158.0.8127.91 with both firmware ZIPs. Its keyboard, score, program/CC, panic, level meter and stereo WAV exporter were exercised. WAV export rendered 270,212 frames at 48 kHz on each instrument. The separate transport test consumed known stereo pairs across a ring wrap, inserted exactly 254 missing frames and counted two underrun quanta. Timing measurements reflect this Linux execution environment. The 300-second JP test covered one recurring four-note chord workload on Linux. Safari, physical audio interface latency and the full polyphony matrix remain unmeasured.

## Timing

These are observations from headless Chromium on Linux and Node 24.22.3, both using the supplied firmware. With the first release engines, in the 6.5-second native-rate offline trace, the cycle JP JIT ran at 2.28 times real time, the desktop JP JIT at 2.01 times, and Virus B at 1.34 times.

The current engines were timed against those first engines on one Apple M5 Max with Node 26.13.1, interleaved, best of five runs each. Every run hashed its PCM and matched the native digest. The background load average was about 5. The details are in `evidence/offline-speed-m5.json`.

| Score | First release | Current | Speedup |
|---|---:|---:|---:|
| JP-8000 cycle JIT | 1,934 ms | 884 ms | 2.2 |
| JP-8000 desktop JIT | 2,293 ms | 1,214 ms | 1.9 |
| Virus B JIT | 3,094 ms | 1,259 ms | 2.5 |

The JP gain comes from scheduling ERAM transactions at compile time, 96-cycle segments and fewer board-loop divisions. The Virus gain comes from the region compiler described in [the architecture](ARCH.md). VERIFIED: The Virus row is the best of eight interleaved pairs on the supported firmware; the medians were 3,182 ms and 1,312 ms. The JP exports kept their earlier SHA-256 values, so the converter and the JP core produce identical bytes at the output rate. In one live headless Chromium run per instrument on the same machine, neither instrument lost a frame (`evidence/demo-live-m5.json`). That run does not qualify continuous live playback. The Virus trace executed 44,323,576 fractional multiply or multiply-accumulate instructions in runtime-generated Wasm. Empty polling iterations have their own counter.

The following real AudioContext runs used 48 kHz stereo, a 2,048-frame FIFO and a two-second musical preroll. In the nine-second captures, every stereo pair actually delivered from the ring matched the corresponding offline pair exactly. The instrument clock advances only for delivered audio. The worklet counts every missing frame and zero-fills that part of its output.

| Workload | Output frames | Missing frames | Underrun quanta | Render-graph p99 |
|---|---:|---:|---:|---:|
| JP-8000 cycle, 9 s | 432,000 | 768 | 6 | 173 microseconds |
| Virus B, 9 s | 432,000 | 41,472 | 324 | 164 microseconds |
| JP-8000 cycle, earlier 300 s chord run | 14,400,128 | 76,160 | 595 | unavailable |

The short-run p99 values measure the enclosing Chromium audio graph by trace, including the capture processor. Its maximum reached 8.108 ms for JP and 6.269 ms for Virus B, exceeding the 2.667 ms quantum on both. The five-minute run used the earlier JP core identified in its receipt. A nine-second JP run on that earlier core had zero underruns. One fresh start therefore cannot qualify continuous live playback. Offline render and DAW freeze render to completion independently of the audio deadline. The workstation, release audio driver, target Mac and physical synth remain untested.

## Toolchain variants

Each variant rebuilt both engines from a copy of `vendor/gearmulator` and ran interleaved against the shipped build on the supported firmware. Every render stayed bit-exact. Positive changes mean the variant was faster. Details are in `evidence/toolchain-m5.json`.

| Variant | Virus B JIT | JP-8000 JIT | Kept |
|---|---:|---:|---|
| wasm-opt `-O3` instead of `-O2` at link | −1.0% | +0.8% | no |
| `-mtail-call` (59 and 8 tail calls emitted) | −2.4% | −1.8% | no |
| Emscripten 7.0.0-git | +1.5% | +1.4% | no |
| `-pthread`, shared memory and atomics | −1.1% | −0.7% | no |
| wasm64 (`MEMORY64`), interpreter mode | −15% | −20% | no |

VERIFIED: All differences except wasm64 are within the run-to-run spread of these best-of-five figures. Emscripten 7 is an unreleased Homebrew build and needs a source fix. Wasm64 cannot run either runtime compiler, which emits wasm32 code against the engine memory. VERIFIED: Emscripten 5.0.4 has no OpenMP header; a 7.0.0-git OpenMP probe ran on 18 threads. Neither engine has a parallel loop to give it; the [architecture](ARCH.md) explains the rack's thread-per-instrument model instead.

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
