# defuss Vaccine B

This site recreates the front panel of a 1999 virtual analog desktop synthesizer and plays it on the instrument's firmware, emulated in WebAssembly: the bundled free firmware, or a ROM you supply. It has the desktop unit's 32 knobs, 30 buttons, 53 LEDs and 16×2 display, in the hardware's arrangement. On top of the panel the site adds a performance keyboard with a bend and modulation stick, Web MIDI input, a list of the firmware's patches, presets kept in the browser with `.syx` export and import, and offline rendering of a recorded take to WAV.

## Run it

```sh
make docs     # builds docs/vaccine_b/app.js, app.css, render-worker.js and lib/ (gitignored)
make start    # serves it at http://127.0.0.1:4173/docs/vaccine_b/
```

`make docs` copies the library's worker, worklet, this instrument's engine and the bundled free firmware (`firmware/vaccine-b-free.bin`, [its notes](../../firmware/README.md)) into `lib/`. POWER boots the free firmware unless you load your own 512 KiB flash image under Firmware & MIDI. Your image stays in this browser (IndexedDB) and is never uploaded; forgetting it brings the free firmware back. `docs/coi.js` makes the page cross-origin isolated on hosts that cannot send the COOP and COEP headers.

## How it works

The emulator replaces the instrument's panel controller with its own MIDI implementation, so unlike on the JL8000 there is no panel firmware to drive. The page plays the controller's part: it reads the patch the way an editor does and writes each parameter in the instrument's own SysEx format.

```mermaid
flowchart LR
    P["panel and its rules<br/>panel.tsx, rules.ts"] -->|"parameter change SysEx<br/>(part 0x40, pages A and B)"| E["firmware<br/>in the render worker"]
    K["keys, stick, Web MIDI"] -->|"notes on MIDI channel 1"| E
    S["patch select, presets"] -->|"bank select + program change,<br/>single dump to the edit buffer"| E
    E -->|"single dump of the edit buffer"| D["display, knob positions, LEDs"]
```

- A single is 256 bytes, page A then page B; the name is page B bytes 112 to 121. VERIFIED: `src/protocol.test.ts` reads a ROM bank's single and, after a bank select and program change, the same name from the edit buffer; it writes cutoff (page A 40) and Osc3 Volume (page B 42) by SysEx and reads both back.
- A preset is the edit buffer as the instrument holds it, and a dump of it to the edit buffer restores it exactly. A ROM single's bytes would not: the edit buffer keeps them in a newer preset version with page B moved, so presets are always read from the edit buffer. VERIFIED: `src/protocol.test.ts`.
- Every knob stands where its value is from the first frame. MASTER VOLUME starts at the stored volume, which the page writes into the knob's markup before the knob component starts; a value written afterwards had been lost, so the knob drew 0 while the gain played the stored volume. Each DEFINABLE knob stands at the value of the parameter it is assigned to (or the last value it sent to a MIDI controller), and VALUE at what it edits: the menu parameter, the LFO amount, the store slot, or on the patch page the program, which turning it then selects. VERIFIED: `browser_check.py` reloads a stored volume and assigns DEFINABLE 1 to Patch Volume.
- `src/rules.ts` holds the panel's rules: which parameter a knob edits (FILTER SELECT chooses the filter that RESONANCE, ENV AMOUNT and KEYFOLLOW edit; an oscillator's SHAPE decides whether WAVE SEL / PW picks a wave or the pulse width), which LEDs light, the menus and the LFO AMOUNT steps. They follow the owner's manual. VERIFIED: `src/site.test.ts` checks the rules and that every parameter the panel names exists.
- Parameter names, ranges and value names come from Gearmulator's parameter table for this instrument family (the library's `src/virus/param-table.ts`, generated from its GPL-3.0 `parameterDescriptions_C.json`). The table describes the later C model, a superset; the B ignores what it lacks.
- Web MIDI is on by default: POWER asks for access once, and every input then plays on any channel. Program changes select programs in the current bank. VERIFIED: `browser_check.py` records a stand-in keyboard's note into a take, then sets the input to None and records nothing.

Why this design rather than a generic editor with sliders: the panel is the instrument's interface, and its shared knobs, select buttons and LED columns are how its sounds are edited. Sending parameter changes keeps the emulated engine the only source of sound, so a patch made here plays the same on the hardware.

## Patches, presets and takes

The Patches view reads all 128 names of a bank from the running instrument and selects one on click. A preset stores the edit buffer in `localStorage` through defuss-store with validated persistence, and exports as a single dump with the preset's name in its name bytes.

A take records every message the page sends, with its time, from the edit buffer read when recording began. The render worker boots a second instrument on the same firmware, writes that single to its edit buffer, settles for 0.5 s and plays the take into a WAV file. VERIFIED: `src/takes.test.ts` reads the take's single back from the edit buffer after a render, and two renders of one take from the same start are identical. A take does not null-test against the live sound: the audio depends on what played before, through free-running oscillator and LFO phases. A program change in place of the dump differs as much (probe, 2026-12-09).

## Built with

defuss-shadcn knobs, buttons, cards, tables and form controls; defuss-morph for the components and DOM updates; defuss-dom-router for the views (hash mode, so any static server works); defuss-store for preferences and the preset library.

The page is TSX function components on defuss-morph's JSX runtime, laid out as the JL8000 site's: `src/controls.tsx` (knob, button, button group, LED column, section), `src/panel.tsx` (the face, which handles its controls' events in one place), `src/views.tsx` (this site's views) and `src/main.tsx` (renders them once and wires the engine). The keyboard and stick, MIDI input, header, Presets and Record & render views, firmware store and router are shared with the JL8000 site in `docs/shared/`, given this instrument's channel, routing and database; the dot-matrix display is the JL8000 site's `src/lcd.ts`. VERIFIED: `browser_check.py` passes on the components.

## What it leaves out

- Multi and multi-single mode.
- The global settings.
- Compare, and naming on the store page. The Presets view names sounds instead.
- The stored value beside a knob's new one on the display.

The RATE LEDs pulse at the rate the knob sets, not with the engine's LFO phase. The look follows a photograph and the manual's drawings; the logo and maker's name are this project's.

## Privacy

The firmware image you load stays in this browser (IndexedDB) and is never uploaded. Presets and preferences stay in `localStorage`. Rendering runs in a worker on your machine.

## Check it

`python3 docs/vaccine_b/browser_check.py output/e2e [--firmware <your image>.bin]` drives every view and the panel in Chromium, on the bundled free firmware; `make e2e` runs it. With your image it also loads that, plays a note on it, forgets it and boots the free firmware again. It also measures the panel's alignments, such as SHAPE above AMOUNT and the two envelopes' knobs above each other: 26 offsets that must be 0 px. Results land in `output/e2e/vaccine-b-site.json`, with the rendered take and the exported presets.
