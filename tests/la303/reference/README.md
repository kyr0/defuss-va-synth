# LA-303 differential tests

Run from the repository root after `make setup`, with Node 24 and a C++17 compiler. The runners check the hashes of all twelve included Lemus source files before building the native CPU board and analog voice. The reference revision is `295a68f5f30896d67d532f4cdf606d0aaae00189`.

```sh
make la303-oracle   # controller comparison, report in output/la303/controller.json
make la303-audio    # voice and factory-sequencer comparison, report in output/la303/audio.json
```

The commands use the shipped open controller, WASM and captured reference observations, and report without failing. Run the Python commands behind them (`tmp/venv/bin/python tests/la303/reference/controller.py --candidate firmware/la303.bin --report output/la303/controller.json --strict`, likewise `audio.py`) with `--strict` for a failing exit status on any difference; the shipped ROM exits non-zero there (136/202 controller cases, 0/24 libre factory PCM, see [VERIFICATION.md](../../../VERIFICATION.md#libertas-acid)). Both commands still write detailed reports. Use `--only tempo-120` to select controller scenarios, or `--voice-only` to isolate the direct MIDI and factory timbre tests. For an independent source checkout, pass `--lemus /path/to/lemus` or the directory containing its original core files.

## Controller

VERIFIED: Both 2 KiB programs execute on the same µCOM-43 core, switch matrix, port latches, RAM bus and clock when the original is supplied. The fixture contains pin transitions, LED observations and RAM at physical addresses. It contains no controller instructions. A scenario supplies the same timed panel input to each image. The benchmark separately compares all three battery-backed 1K × 4 chips and nineteen documented internal RAM locations at the same checkpoints.

VERIFIED: The 202 scenarios cover the seven selector positions in A and B, eight slots per section, all four modes, physical pitch/time entry, pattern memory after reset, tracks, 16/64/128/192-measure addressing boundaries, track insert and delete, pitch modifier review, chains, live pattern selection, PITCH MODE transposition and cancellation, accent, slide, tie, rest, triplet timing, internal clock and DIN clock pulse width/start phase.

At each 48 kHz frame the runner reads the pitch/accent latch on strobe and detects gate and slide changes. Shorter physical pulses can lie between samples. Ten additional pin programs run at 384 kHz to resolve individual 8.8 µs controller cycles, short PI1 latch pulses and the low gap inside a sustained slide. Their event streams and pulse widths are recorded separately. High-rate pulse width checks require matching counts and matching minimum, median and maximum within one 384 kHz sample.

A whole-scenario pass requires identical event values/counts, edges within 96 frames (2 ms), identical sound pins and all external nibbles at every checkpoint, and all 21 panel LEDs on the same side of 30% brightness. Internal-state results are reported per address because a short timing difference can alter prefetch or scan state at the instant of observation. The report counts active reference cases separately so a pair of silent traces is identifiable.

### Full controller pin traces at 384 kHz

The `primaryPins384k` section reruns the same 202 physical input scripts at 384 kHz. It measures pitch/accent strobes, gate and slide independently of the 48 kHz outcomes. Each trial retains counts, the first differing value or event, and signed timing errors for matching value streams. The report identifies the stimulus, pinned board and both controller images by hash. The commands below run these traces or regenerate their ROM-free fixture.

```sh
python3 tests/la303/reference/primary_pins.py --candidate firmware/la303.bin --report pins384k.json --strict
python3 tests/la303/reference/primary_pins.py --original /path/to/dump.bin --capture tests/la303/reference/primary-pins-fixture.json
```

### TIME review and real-time tap writing

VERIFIED: Eight supplemental workflows report their own totals. With the sequencer stopped, pressing TIME followed by TAP displays NOTE, TIE and REST on the DOWN, UP and ACCENT LEDs. The test samples each contact hold and release, exit to NORMAL, external RAM and sound pins. In PATTERN WRITE the real-time fixture starts RUN, presses PATTERN CLEAR to arm, then taps a rhythm. The inputs distinguish short presses, a held TAP, a held white sustain key, empty steps and triplets. The report includes both controllers' note/flag rows, reversed IC5 pitch buffer, LED masks and metronome pitch strobes at the recorded frames.

The five recording performances also run at 384 kHz with the same input timings. The `timeWorkflows.recordingPins384k` section names each stimulus and records both controller hashes, pitch/accent strobe, gate and slide event counts, event value/order agreement and signed timing errors. Relative to the reference, a positive error is late. Each high-rate verdict retains the 2 ms limit.

```sh
python3 tests/la303/reference/time_workflows.py --candidate firmware/la303.bin --report time-workflows.json --strict
python3 tests/la303/reference/time_workflows.py --original /path/to/dump.bin --capture tests/la303/reference/time-workflows-fixture.json
```

## Voice and complete preset arrangements

VERIFIED: Native reference audio uses Lemus Voice and the factory 500 Hz TM3 calibration. The full-cutoff setting is solved from the native circuit's frequency law for a 2300 Hz target. The runner compares every PCM frame before compression, resampling, loudness normalization or phase alignment. Acceptance requires a relative RMS residual of at most −36 dB, a peak absolute error at most 0.02 of full scale, and an absolute RMS level difference at most 0.2 dB. The report records exact byte equality as well as a −300 dB display floor.

VERIFIED: The direct MIDI suite renders both oscillators, note ranges, overlapping/repeated notes, the velocity 99/100 accent boundary, sustain, seven knob sweeps and the actual factory patches. Sample rates range from 32 to 192 kHz. A separate sequenced sweep plays each factory arrangement through the production TypeScript Device, panel protocol and shipped WASM at 48 kHz. Its native comparison drives Voice with original controller pin transitions for exactly the same arrangement. The report distinguishes PCM residuals from pitch/accent/gate/slide edge timing. These comparisons measure agreement with the pinned emulator under the recorded inputs.

VERIFIED: For phase-sensitive comparisons, three additional descriptive errors resolve changes in level envelope and spectral shape. Each is a relative L2 distance against the reference, in percent. The envelope uses nonoverlapping 10 ms RMS measurements. The STFT uses a Hann window equal to the smallest power of two covering 32 ms and a quarter-window hop. Its magnitude error retains time, while the mean-spectrum error pools each bin's energy across the take. The per-pin table reports how many complete event streams agree and the median, 95th percentile and largest timing error across the events in those matching streams. Gate rises and falls also have signed latency and separate early/late counts. These figures supplement the PCM and pin acceptance criteria.

VERIFIED: The native pin diagnostic replays the same 24 factory arrangements, with identical elapsed times, at 384 kHz. It executes the supplied `--firmware` on the native board (default `firmware/la303.bin`) against captured original pin events. Its counts and timing errors are separate from the 48 kHz WASM and PCM outcomes. To measure sampling loss, it also downsamples each fixed 384 kHz slide trace to 48 kHz at all eight possible grid offsets. Rising and falling edges inside one sample disappear when both endpoints have the same value.

## Original-ROM evidence

`make la303-evidence` needs `LA303_ORIGINAL_ROM` (a raw image or MAME ZIP; its SHA-256 must be that of the µPD650C-133) and writes two reports to `output/la303/`:

- `oracle_controls.py` runs `controller.py` twice against the captured fixtures, once with the original image and once with 2,048 zero bytes. It records the positive and negative controls that `evidence/la303-oracle-controls.json` holds.
- `preset_cycles.py` plays two cycles of every factory preset through the packaged instrument, once with each ROM (`preset_cycle_render.mjs`). It compares control pins at the quarter and three-quarter points of each step, and one-third-octave spectra, using NumPy 2.3.5 and SciPy 1.17.0, which `uv run --script` installs. `preset_cycle_pins.py` repeats the arrangements on the native board at 192 kHz. The result is `evidence/la303-preset-cycles.json`.

Both write the ROM's hash, never its bytes. Copy a report into `evidence/` once it is reviewed.

## Refreshing the fixtures

Supply a local 2048-byte µPD650C-133 dump with SHA-1 `7a4236b2bc9a5cd4c80c63ca1a193e03becfcb4c`. Both capture commands save observed outputs. The audio command also runs the complete factory bank through the production Device with the supplied original installed as a positive control.

```sh
python3 tests/la303/reference/controller.py --original /path/to/dump.bin --capture tests/la303/reference/controller-fixture.json
python3 tests/la303/reference/audio.py --original /path/to/dump.bin --capture tests/la303/reference/factory-fixture.json --report audio.json
```

For a live comparison without updating either fixture, add `--original /path/to/dump.bin` to the ordinary commands. The sequenced audio run checks that a fresh original capture agrees with the checked-in factory traces.
