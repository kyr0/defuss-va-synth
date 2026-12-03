# Native reference audio

The Linux x86-64 harness boots the pinned `μcor`/Gearmulator 2.2.2 device directly and writes channels 1 and 2 as interleaved little-endian float32. Each render starts a separate process, uses the firmware's power-on patch, and passes zeroes on all input channels. JP initializes its own battery RAM file in the process working directory. Virus selects device model B explicitly. The tests use the user's local 512 KiB flash images.

## Reproduce

From the repository root, use a C++17 compiler, CMake, Ninja, Python 3.11+ and NumPy. Keep the tests' generated ROM-dependent RAM, logs and PCM in your private work directory. Set `JP_ROM` and `VIRUS_ROM` to the flash image paths. Use a fresh private build directory for each upstream revision.

```sh
WORK=$(mktemp -d)
tar -xJf vendor/gearmulator-2.2.2-ucor-source.tar.xz -C "$WORK"
python3 native/oracle/build.py "$WORK/gearmulator" "$WORK/native-stock"
python3 native/oracle/build.py "$WORK/gearmulator" "$WORK/native-interpreter" --target jp --esp-interpreter

python3 tests/oracle/verify.py jp8000 "$WORK/native-stock/obj/oracle-jp" "$JP_ROM" "$WORK/jp-stock"
python3 tests/oracle/verify.py jp8000 "$WORK/native-interpreter/obj/oracle-jp" "$JP_ROM" "$WORK/jp-interp"
python3 tests/oracle/verify.py virus-b "$WORK/native-stock/obj/oracle-virus" "$VIRUS_ROM" "$WORK/virus"
```

Append `--candidate CAPTURE.f32le --require-exact` to verify byte equality against a Wasm capture with the same trace, native rate and duration. Omit `--require-exact` to report the first differing frame, RMS and peak difference. Append `--json FILE.json` for the numerical receipt. The oracle applies no time shift, gain fit or resampling.

## Score and controls

Absolute frame indices and MIDI bytes are decimal in `tests/oracle/*.tsv`. The output is about 6.5 seconds, including the silent boot interval. Blocks contain up to 128 native frames and stop exactly at every MIDI event. The event enters the next block at offset zero. All frame indices are zero-based.

| Model | Rate | Frames | A3 on/off | A4 on/off | Filter edit |
|---|---:|---:|---:|---:|---:|
| JP-8000 | 88,200 Hz | 573,300 | 264,600 / 330,750 | 396,900 / 463,050 | CC74 at 295,470 |
| Virus B | 46,875 Hz | 304,688 | 140,625 / 175,781 | 210,938 / 246,094 | CC40 at 157,031 |

Both notes use channel 1, velocity 100 and note-off velocity zero. Four paired controls repeat the original score, omit all MIDI, omit just the last note-off, or add just one filter cutoff CC with value zero. The test gates include byte-identical repetition, a score peak at least 20 dB above the blank, a roughly octave-separated pair of spectral peaks and time-localized effects of the three edited traces. The peak frequency is the largest left-channel Hann-windowed FFT bin between 55 and 1,500 Hz, after subtracting the matched blank render.

## Measurements

| Candidate | Independent native path | Compared stereo frames | Peak absolute difference |
|---|---|---:|---:|
| JP-8000 Wasm guest JIT | Native C++ ESP interpreter | 573,300 | 0 |
| JP-8000 Wasm guest JIT | Stock desktop x86-64 ESP JIT | 573,300 | 0.2091965675 |
| Virus B Wasm guest JIT | Stock desktop x86-64 DSP56300 JIT | 304,688 | 0 |

The native JP control uses the same H8, board, factory RAM reset and MIDI code as the desktop JIT. The single preprocessor change in `build.py` selects the original C++ `step_cores()` loop on the x86-64 CPU. The JP fallback Wasm interpreter and the Wasm guest JIT also produced identical PCM.

A separate JP diagnostic enabled the desktop optimizer on one ESP chip at a time, keeping the other three chips on the native interpreter. ASIC3 alone accounts for the first difference from the interpreter at frame 133,625, before MIDI. ASIC0 first changes the A3 response at 264,915. ASIC1 first changes the A4 response at 397,212. ASIC2 agrees throughout this trace. Doubling the interpreter loop to 768 cycles, or grouping those cycles by core, leaves this score byte-identical to the 384-cycle interpreter. Two upstream choices account for the difference on this trace:

1. On a structural DSP program write, the desktop optimizer sets `m_programDirty = 3`. Repeated writes restart the countdown. The old compiled program remains active until the third subsequent DSP sample callback. The cycle interpreter sees newly written PRAM on the next step. Changing only the desktop countdown to 1 removes the large oscillator-phase differences and leaves a peak error of 0.0000371933 and RMS error of 0.00000935165.
2. On ERAM writes, the cycle interpreter applies the modeled lossy compression routine `crunch()`. The stock x86 emitter intentionally stores uncompressed words. Bypassing only `crunch()` in the native interpreter makes its entire output byte-identical to the desktop JIT with immediate activation. Both captures hash to `90a00276f5cd50a3519ee56cede2e4894c51a3381c4b60c7fe8582c4f770884e`.

Reproduce every ablation and the instrumented-vs-unmodified control from the same package source:

```sh
python3 tests/oracle/ablate_jp.py "$WORK/gearmulator" "$JP_ROM" "$WORK/jp-ablation" --json "$WORK/jp-ablation.json"
```

The runner uses a separate private build, renders each variant at the same native rate with the original score, and verifies byte equality of the two converged outputs. Its numerical report is `tests/oracle/jp8000-ablations.json`. Determining which execution semantics match a physical JP-8000 requires a separate hardware reference.

To check all five independent captures through the public offline Wasm API, including the blank score, filter and note-off controls, run:

```sh
node tests/oracle/compare_controls.mjs jp8000 "$JP_ROM" "$WORK/jp-interp" "$WORK/jp-wasm-controls.json"
node tests/oracle/compare_controls.mjs virus-b "$VIRUS_ROM" "$WORK/virus" "$WORK/virus-wasm-controls.json"
```

All ten captures were byte-identical to their respective native references with compiled guest code executing in every run.

The JSON files in `tests/oracle` record firmware and PCM hashes, blank and score peaks, dominant frequencies and change points for all controls. The measurements cover these firmware versions, patch, trace and capture lengths.
