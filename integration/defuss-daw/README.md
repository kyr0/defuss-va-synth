# defuss-daw 0.2.2 VA track adapter

Listen to [Lumen Relay v1, 136 BPM](examples/lumen-relay-v1-136bpm.wav) or open its [editable project](examples/lumen-relay-v1.daw.json). The two-bar F minor arrangement has two independent LT-8000 instances and a FluidSynth GM kick. The lead opens its filter across each bar. The pad uses slower attack and release. A [portable lead track](examples/lumen-lead-v1.daw.json) and its [stereo stem](examples/lumen-lead-v1.wav) accompany the mix.

## Run locally

From the VA synth project root, run these commands. The installer takes the original 0.2.2 source ZIP or a compatible 0.2.2 source checkout. It writes into a new directory. Its default synth input is this project's built `dist/`.

```sh
python3 integration/defuss-daw/apply.py /path/to/defuss-daw-v0.2.2-20261201-source-4f4b21e205.zip ../defuss-daw-va-0.2.2
cd ../defuss-daw-va-0.2.2
npm ci
npm run build
npm start
```

Open the localhost URL printed by the server. In the DAW, open the example using the project import control. Select the lead or pad and open its instrument inspector. Under **Firmware**, choose the extracted LT-8000 v1.05 512 KiB BIN from your ZIP. The implementation verifies the entire SHA-256 digest. Linking once supplies every track for that model in the current document. For a new track, choose **va** in the instrument engine selector. Original drum and SoundFont defaults still go through FluidSynth.

The inspector edits the model, zero-based MIDI program, release tail and automation. Automation uses a JSON array in ascending DAW step order. Each point sends a channel-one program change or control change. The DAW resolves scale degrees, chord-relative notes, tempo maps and meter before the adapter timestamps MIDI.

```json
[
  { "step": 0, "cc": 74, "value": 55 },
  { "step": 8, "cc": 74, "value": 97 },
  { "step": 16, "program": 1 },
  { "step": 16, "cc": 74, "value": 68 }
]
```

CC74 controls LT-8000 cutoff. Virus B uses CC40 for cutoff. Automation is channel-wide. Use separate tracks and VA instances for independent overlapping controller changes. The adapter sends DAW note pitch, duration and velocity. Per-note pan, bend and cutoff fields from the sample inspector have no VA-specific mapping.

## Save, restore and freeze

**Export track project** writes a native single-track DAW project with the conductor, note bindings, applicable placements, program, automation, tail and expected firmware digest. The exported gain accounts for the source mixer's automatic group normalization. Open the JSON with the normal DAW project import control. A restart or reload requires relinking the BIN. Firmware is held in an in-memory map. The project, browser snapshots, sample banks and WAV metadata receive no firmware bytes.

**Freeze stereo WAV** follows the DAW track export through its mixer. The render worker instantiates a fresh JIT-backed synth, delivers the score as frame-timed MIDI at the requested sample rate, and renders through the arrangement endpoint plus the configured release/effects tail. Tail settings run from 0.25 to 10 seconds. The DAW retains its existing 1.4-second minimum export tail. Longer tails are explicit artistic choices. The inspector exports a post-mixer stem and preserves the editable instrument track.

DAW note audition uses a live VA renderer worker, shared-memory PCM ring and AudioWorklet. Arrangement playback uses the 0.2.2 transport's pre-rendered stereo AudioBuffer. Rendering speed affects startup delay, while playback of that completed buffer follows the browser audio clock. Use localhost or serve the patched DAW with COOP `same-origin` and COEP `require-corp` for live previews. An unlinked active track reports which firmware to supply. Freezing an independent track only requires the VA models it uses.

## Reproduce the checks

Use a Python environment with Playwright and Chromium. Run from the synth root. The optional artifacts directory receives only original composition audio and project JSON.

```sh
python3 integration/defuss-daw/check.py \
  --daw ../defuss-daw-va-0.2.2 \
  --jp-bin /path/to/private-jp8000-v1.05.bin \
  --chromium /path/to/chromium \
  --artifacts output/daw-example
```

The check drives the patched studio, rejects a mismatched flash, plays the arrangement, changes the control trace, exports/reopens a portable track, checks stereo signal and a sounding tail, and compares whole-file WAV hashes. It also renders the stock FluidSynth kick and auditions the lead through the live JIT. See `evidence/daw-0.2.2.json` in the synth root.

The verified source archive SHA-256 is `4f4b21e205da8beae0a471f6bbd049c7c9698f9d88d1304a7ef51ad9b37a0f6c`. Keep the synth project's license, notices and corresponding source with redistributions of the patched build. The DAW's own package notices and sample licenses accompany its normal build.
