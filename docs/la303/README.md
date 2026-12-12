# defuss LA-303

From the repository root, `make docs` and `make start` serve the site at `http://127.0.0.1:4173/docs/la303/`. The page uses the public `VaSynth` audio worklet and `OfflineVaSynth` WASM renderer. Web Audio needs a user gesture and the live renderer needs cross-origin isolation. Use the supplied server or the repository's static-site deployment.

## Panel

Choose a sound and a pattern on the panel's right and press **Run / Stop**. Any panel button enables audio first and then reaches the board, so the first press of Run / Stop also starts the sequencer. The **Power** switch at the panel's top left, left of **Waveform**, switches audio on without starting the sequencer, and off; its lamp lights while audio runs and blinks while it starts. The upper six knobs control tuning, cutoff, resonance, envelope modulation, decay and accent. The slide switch above the defuss lettering selects sawtooth (left) or square (right). Volume at zero operates the board's power switch.

- Drag any knob horizontally. The full range spans 120 px. Shift gives fine control, a double click on the knob resets it, and the focused range input accepts arrow keys. The readout under each knob shows its value (Tempo in BPM, Track and Mode by position); a double click on it types a value. Track and Mode are stepped selectors.
- The upper row of buttons (Pattern Clear, Pitch Mode, the sharps, Time Mode, Back) shares one centre line and the lower row (Run / Stop, Function, the eight pattern keys, the four time keys, Write / Next) one baseline. VERIFIED: `browser_check.py` measures both rows at desktop and tablet widths.
- With audio on, **A W S E D F T G Y H U J K** play C2–C3. **O L** extend to D3. Space toggles transport outside focused controls. The 23 front-panel buttons operate distinct switch contacts. Hold across keys for combinations or use the keyboard's Enter/Space on a focused switch.
- In **Pattern Play**, white keys select patterns 1–8 and the Accent/Slide switches select section A/B in normal mode. Tracks 1–2, 3–4, 5–6 and 7 select groups I–IV. Run/Stop drives the run latch. Pitch DAC, gate, accent, slide and LED readouts come from the board.
- In **Pattern Write**, press Pitch Mode: each pitch key writes its note and moves to the next step, and Tap skips a step. Press Time Mode and enter the rhythm with Transpose Down (note), Transpose Up (tie) and Accent (rest). Press Function to commit the staged pitches to the selected slot. A physical click lasts at least one matrix scan. The step editor writes the current slot directly, including pitches, rests, ties, transpose, accents, outgoing slides and the triplet marker. Sixteenth patterns hold 1–16 steps, triplets 1–15. An outgoing slide to the same pitch and a tie can share the same memory representation.
- In **Setup**, select a port and channel under **MIDI input**. External MIDI notes drive the voice. **Overlapping notes** decides what a note that starts while another is held does. **Retrigger every note**, the default, restarts the envelopes as an unslid sequencer step does; the sustain pedal then slides. **Slide (TB-03, TD-3)** glides to it without restarting them, as those instruments take MIDI. Why retrigger by default: played on a keyboard, notes overlap by a few milliseconds, so in slide mode a fast line slid throughout and faded out. VERIFIED: `docs/la303/src/overlap.test.ts` renders eight overlapping notes in both modes. On the computer keyboard, Shift accents a note. CC104, 74, 71, 12, 75/13, 16 and 7/11 control tuning, cutoff, resonance, envelope modulation, decay, accent and volume. CC64 is sustain. **Follow external MIDI clock** selects MIDI timing rather than the internal clock: the sequencer then steps on MIDI clock (F8) and answers Start, Continue and Stop. VERIFIED: `browser_check.py` starts the pattern with Start and a clock train and stops it with Stop.

## Sounds, patterns, RAM and firmware

**Sound** lists 24 factory sounds by Trance, Techno, Eurodance and Industrial and sets the six tone knobs, the waveform and the volume. **Pattern** lists the pattern library, 222 original patterns in 30 styles of Trance, Techno, House, Eurodance, Electro, Breaks and Hardcore (`LA303_PATTERNS`, which includes the 24 factory presets' phrases). Choosing one writes its steps to the selected memory slot and sets its tempo. The arrows step through either list and wrap around. Why two selectors rather than one preset list: the instrument keeps its tone knobs apart from its pattern memory, so any sound plays any pattern. The disk button saves the sound, the pattern and the tempo under a user name; both selectors then list it under User presets. Reusing the name replaces its entry. Factory sounds and patterns remain available. The **Presets** view lists the user presets to rename, load, export or delete them, and exports and imports versioned JSON banks. Import merges by name after validating the complete bank.

Switching audio off snapshots all 3,072 RAM nibbles to browser storage. The next boot restores the full pattern and track memory. A preset is one sound and pattern. **Export memory / Restore memory** handle the complete battery image, independently of the preset bank. The default firmware is the bundled libre image. Switch audio off to select another raw 2,048-byte ROM locally, or select **Use built-in**. A selected ROM stays in memory for the current tab and is never uploaded.

In **Setup**, **Render pattern** exports the selected sound and steps at 44.1 or 48 kHz into a stereo 16-bit PCM WAV. Select 1, 2, 4 or 8 four-beat bars plus 350 ms of release. The offline worker uses the same WASM board and selected firmware as the live instrument. The site footer links the engine's source on [GitHub](https://github.com/kyr0/defuss-va-synth/tree/main/native/la303).

## Browser verification

`make e2e` builds the site and runs this check with the other instruments. To run it alone from the repository root:

```sh
make docs
tmp/venv/bin/python docs/la303/browser_check.py output/e2e --chromium /path/to/chromium
```

Add `--firmware /path/to/d650c-133.ic8` to play a stored pattern through your original controller image in Chromium. The default tests the same upload path with the shipped libre ROM.

With Playwright's own Chromium installed, omit `--chromium`. The test captures desktop/mobile panels, drags the knobs with real pointer events (the shared knob component from defuss-shadcn), measures the pitch change in the audio worklet, checks the physical matrix and battery retention, exercises every view (Instrument, Presets, Setup, Guide and an unknown route), both selectors, typed knob values, a panel press with audio off, the step editor, MIDI input and clock, preset persistence and import/export, and verifies the exported WAV's header, length and non-silent PCM. Results are written to the supplied output directory.
