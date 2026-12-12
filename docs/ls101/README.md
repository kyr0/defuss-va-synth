# defuss LS-101

The instrument models a classic monophonic analog synthesizer of the original vendor, its voice and its performance controller, in WebAssembly, on an open controller program (`firmware/ls101.bin`, compiled from `native/ls101/controller.c`). `make docs` builds this site and `make start` serves it at `http://127.0.0.1:4173/docs/ls101/`; press **Power** and play the keyboard.

## Play and program

- The panel has 32 keys from F3 to C6 at the middle register and 8-foot oscillator range. A4 is 440 Hz with Tune centered. Computer keys A through K play around C4. Z and X shift the computer keyboard. Web MIDI input accepts notes on the selected channel, pitch bend, CC1 and CC64. Note velocity opens the same gate at every positive value.
- Set the levels of saw, pulse, divided sub and noise independently. Sub offers a square one or two octaves down and a quarter-duty pulse two octaves down. Pulse width takes its modulation from the envelope, the triangle LFO or the manual slider. The main modulation selector controls the signal routed to VCO and VCF.
- The resonant four-pole low-pass can oscillate with all four mixer levels at zero. Try **Filter sine**. Envelope and gate are separate amplifier modes. Gate + trig retriggers on new keys and uses last-note priority. Gate and LFO use low-note priority. Portamento has Auto, Off and On settings. Arpeggiation uses glide in On.
- **Patch**, in the key rail between the mixer and the filter sections, selects a factory patch or one of yours. Its arrows step to the previous or next patch and wrap around at either end. Moving any control turns the selection into "Edited patch". The 47 factory patches are panel settings in the groups Bass, Trance, Techno, Eurodance, Industrial, 90s and 00s. The basses come first. **Save** stores the panel under a name and replaces your patch of that name. **Delete** asks, then removes the selected patch of yours. Factory patches stay. VERIFIED: `tests/ls101/site.test.ts` plays a note on every factory patch, and each sounds below full scale. `browser_check.py` saves, selects and deletes a patch.
- **Load** starts a sequence. Play keys, use **Rest** for an empty step, **Tie** to extend the last pitch, and **Legato next** before a new pitch to enter a slur. Load again finishes entry. **Play** loops. Press Load during playback to edit after the current step. Existing later steps survive a shorter edit. Step 100 ends entry automatically.
- **Up**, **Down** and **Up / down** select arpeggio order. **Hold** latches a note or chord. After releasing all keys, play the next chord to replace it. **Key transpose** arms a single key relative to middle C. The oscillator follows key transpose independently of filter keyboard tracking.
- **MIDI & CV** exposes independent virtual pitch and gate inputs and the keyboard CV and gate outputs. Input calibration uses 1 V per octave with C2 at 0 V. External pulse clock advances on the rising edge. MIDI clock uses six of the 24 ticks per quarter note for each sixteenth. With either external clock, the rate control continues to drive the LFO.
- **Presets** lists the patches **Save** stores, keeps them in this browser, and imports or exports versioned JSON banks. **Record & render** records the frame where the worker applied each event. Offline playback reconstructs the oscillator, noise, filter, controller and held keys from the beginning of the audio session, then exports the selected interval and release tail. Long sessions therefore take longer to export. The same-rate replay test compares PCM bytes. Choosing another rate re-evaluates the DSP at that rate.

## Package API

```ts
import {
  OfflineVaSynth, ls101Command, ls101Control, ls101Pattern,
} from 'defuss-va-synth';

const synth = await OfflineVaSynth.open({ model: 'ls101', sampleRate: 48000 });
try {
  synth.schedule([
    { frame: 0, bytes: ls101Control('cutoff', 70) },
    { frame: 0, bytes: ls101Pattern([
      { note: 36 }, { note: 36, legato: true }, { note: null }, { note: 43 },
    ]) },
    { frame: 0, bytes: ls101Command('play') },
  ]);
  const { left, right } = synth.render(48000);
  console.log(left.length, right.length);
} finally {
  synth.close();
}
```

Open the live instrument in a user gesture with `VaSynth.open({ model: 'ls101', context, assetBase })`, then connect `synth.output` to `context.destination`. The shipped page supplies cross-origin isolation for the shared audio transport. Copy `worker.js`, `worklet.js` and `ls101_engine.wasm` from `dist/` to the browser's asset base. For a direct browser ES-module import, serve the contents of `dist/` together and import from `dist/index.js`. The Node package resolves its assets automatically.

`LS101_PANEL` defines the control names, MIDI CCs, labels, switch positions and defaults. `ls101Control(name, value)` takes an integer from 0 to 127 for a slider, or a zero-based switch position. `ls101Patch(patch)` generates a complete patch as MIDI messages. `ls101Midi(data, channel)` adapts a complete Web MIDI message including clock, start, continue and stop for the transport. Channel 0 accepts all channels. Send the returned packet when present.

| Operation | Packet |
|---|---|
| Input voltage, 0 to 7 V | `ls101CV(volts)` |
| Unpatch pitch CV | `ls101Command('disconnectCV')` |
| Gate low, high or unpatched | `ls101Command('gate', 0 / 1 / 2)` |
| Internal, external pulse or MIDI clock | `ls101Command('clockSource', 0 / 1 / 2)` |
| External rising or falling edge | `ls101Command('clockEdge', 1 / 0)` |
| Arp off, up, down or up/down | `ls101Command('arp', 0 / 1 / 2 / 3)` |
| Read sequence memory | `ls101Command('readPattern')` then `decodeLs101Pattern(packet)` |
| Monitor outgoing CV/gate changes | `ls101Command('monitorCV', 1)` then `decodeLs101Jacks(packet)` |
| Release clocked and held notes | `ls101Command('releaseAll')` |
| Immediate silence | CC120 or `ls101Command('panic')` |

Read replies with `takeMidiOut()` offline or `onmidiout` live. A buffer can contain several complete SysEx packets. Split at `0xf7` before decoding. Jack notifications give the output frame, CV in volts and the nominal unloaded gate voltage. A virtual jack reports control data inside the application.

## Controller and sound

The native controller is compiled from the LS-101 C source. The WASM engine executes its 2 KiB image. The hardware interface includes a 32-contact matrix, pedal and clock, three DACs, and the P2 latch. MIDI extends the live keyboard by octave-folding outlying notes onto the physical contacts. Imported sequence steps use the physical six-bit pitch range, MIDI 41 through 104; `ls101Pattern` refuses others.

VERIFIED: The comparison exercises ro-mono-101 0.1.7 with the supplied original ROM executing. After each render the VST3 snapshot reports how many cycles its controller executed. The suite evaluates oscillator tuning, pulse width, mixer levels, filter response and tracking, modulation, envelopes, portamento, and dry patches. Physical-unit audio calibration remains unmeasured. [Panel/ROM reference](../../native/ls101/README.md) · [Audio measurements](../../evidence/ls101-lemus-audio.json)

## Reproduce the audio comparison

Install Pedalboard 0.9.26, NumPy 2.5.5 and SciPy 1.17.0 in a dedicated Python environment. Put the original controller image in the ROM folder selected in Lemus. Build the package with `make docs`. The comparison pins the released Linux VST3 by SHA-256; on macOS it takes a build of the 0.1.7 source, checked by its module metadata, and records the binary's hash. It reads the controller snapshot after every render. The strict option returns nonzero for any case outside tolerance. After a comparison that qualifies a new engine, copy its `results.json` to `evidence/ls101-lemus-audio.json` and run `bun tests/ls101/reference/pcm.mjs`, which writes the PCM hashes `tests/ls101/pcm.test.ts` requires.

```sh
python3 tests/ls101/reference/compare.py --holdouts --plugin /path/to/ro-mono-101.vst3 --reference-rom /path/to/original-rom.bin --out output/lemus-audio
python3 tests/ls101/reference/audition.py output/lemus-audio output/ls101-four-patch-ab.wav
bun tests/ls101/listen.ts output/ls101-bassline.wav
make verify
```

The A/B recording plays rubber bass, reed, noise sweep and pluck. In each pair Lemus plays first and LS-101 second. RMS matching makes the spectrum and envelope differences easier to hear. The comparison JSON retains the measured levels.
