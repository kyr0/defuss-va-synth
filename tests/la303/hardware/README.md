# Audio comparison with the original instrument

`measure.py` renders the factory LA-303 WASM at 44.1 kHz and compares its audio with recordings of two physical instruments. It exercises the analog voice through MIDI. Sequencer behavior has a separate test suite.

## Reproduce the measurements

Install Python 3.11+, NumPy, Node, FFmpeg and curl. Give the script a reference directory outside the checkout. The first run downloads about 77 MB and verifies all four SHA-256 digests. Later runs use the same files locally.

```sh
python3 tests/la303/hardware/measure.py \
  --references "$HOME/.cache/defuss-la303/references" --fetch \
  --output output/la303/hardware.json --details output/la303/hardware-notes.json
```

`--wasm FILE` selects a build. `--jobs N` controls parallel renders. VERIFIED: the released report ([evidence/la303-hardware.json](../../../evidence/la303-hardware.json)) binds the WASM it measured; the check `.vae/checks/la303-engine.py` requires that hash to be the shipped engine's. The JSON includes the WASM hash, source URLs, capture hashes, assumptions and measured discrepancies. The output supplies measurements without a fidelity pass threshold. [Checked-in measurements](../../../evidence/la303-hardware.json)

## Recordings

- **Din Sync** published 25 stereo PCM files from an original unit in 2010. The score covers cutoff, resonance, envelope modulation, decay and accent, with 25/50/75/100% sweeps, five baseline positions, both waveforms and accented/plain C2. Of 400 notes, 64 repeat a documented setting. The relative-level comparison removes one gain offset across the entire corpus. This unit contributed to the upstream model fit. [Recording notes and patch chart](https://dinsync.blogspot.com/2010/02/tb-303-reference-recordings-for-x0xb0x.html)
- **Acidvoice** published three original-instrument accent tests with cutoff, resonance and accent labeled. The test measures the first unaccented B-flat2 at its recorded pitch of approximately 116.5 Hz. The first-note comparison assumes saw, zero envelope modulation, 65% decay and center tuning. The MP3s give a harmonic-scale estimate of resonance. Unknown trimmer positions, knob tolerances and encoding limit the interpretation of differences. [Original recording page](https://www.acidvoice.com/tb-3-vs-tb-303.htm) · [Publisher's control chart](https://www.acidvoice.com/images/TB3_Sounds/tb3-accent-problem.png)

The release engine retains its factory 2.3 kHz full-cutoff trim throughout. Upstream fitted components to the Din Sync unit and consulted the Acidvoice recordings. The recordings remain with their publishers. [Upstream calibration history](https://github.com/lemus-dev/lemus/blob/295a68f5f30896d67d532f4cdf606d0aaae00189/machines/tb303/docs/model.md)
