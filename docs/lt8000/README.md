# The LT-8000 in your browser

This site shows the LT-8000's front panel and plays it on the instrument's own firmware, emulated in WebAssembly. Every knob, slider, button, LED and the 16×2 display work as on the hardware. On top of the panel the site adds a performance keyboard, Web MIDI input, presets kept in the browser with `.syx` export and import, and offline rendering of a recorded take to WAV. A Demos view plays MP3 recordings of the free firmware's demo songs and sound phrases.

## Run it

```sh
make docs     # builds docs/lt8000/app.js, app.css, render-worker.js and lib/ (gitignored)
make start    # serves it at http://127.0.0.1:4173/docs/lt8000/
```

`make docs` needs a built library (`bun run build`, which it runs first) and copies the library's worker, worklet, LT-8000 engine and the bundled free firmware into `lib/`. The folder then serves as a static site. On a host that cannot send the COOP and COEP headers, such as GitHub Pages, `coi.js` adds them through a service worker.

## How it works

The page does not imitate the panel's behavior. It drives the emulated board's own panel hardware, so the firmware decides what each control does and what the display shows.

```mermaid
flowchart LR
    P["panel markup<br/>panel.ts"] -->|"button / pot SysEx 0x7D"| E["LT-8000 firmware<br/>in the render worker"]
    K["keys, lever, Web MIDI"] -->|"notes on the Remote Control channel"| E
    E -->|"display, CG RAM, LED latches"| P
    E -->|"DT1 replies to RQ1"| S["knob positions,<br/>presets, takes"]
    S -->|"DT1 to the temporary performance"| E
```

- Buttons and pots go to the emulated panel scan and A/D converter as the emulator's remote SysEx, manufacturer 0x7D. VERIFIED: `tests/panel.test.ts` toggles PERFORM/PATCH by its switch code and reads a cutoff value from the display while SHIFT/EXIT is held.
- The display arrives as its 40-byte character memory and 8 custom glyphs, and is drawn dot for dot from the character ROM (`src/lcd.ts`). The LEDs arrive as the panel's latch bytes. `src/protocol.ts` maps them to LED numbers by the matrix of jp8000-firmware-oss. VERIFIED: in a probe, the LFO 1 waveform LEDs stepped through latch 18 bits 3 to 5 as the button was pressed.
- Notes go out on MIDI channel 15, which the page sets as the firmware's Remote Control channel, so key mode, split, arpeggiator and RPS apply as on the instrument's own keys. VERIFIED: in a probe, a note on channel 15 was silent until that channel was set, then sounded and came back on MIDI out as a key.
- Web MIDI is on by default. POWER asks the browser for MIDI access once, and from then on every connected input plays on any channel, routed like the instrument's own keys; program changes select performances. Firmware & MIDI narrows that to one input, one channel or none. VERIFIED: `browser_check.py` plays a stand-in keyboard right after power-on without any setup, then sets it to None and hears nothing.
- Knobs and sliders show the selected sound: when a press changes the display, the page reads the patch the knobs show by RQ1, then common, and moves them after each. The firmware takes 210 to 360 ms to answer each request, so the knobs follow a preset change in about half a second. VERIFIED: `browser_check.py` measures three changes on every run (median below 750 ms; about 0.5 s on this machine, 1.5 s before this ordering).

Why this design: rebuilding the panel's logic in the page would mean reimplementing the firmware's menus, modes, arpeggiator and motion control, and every gap would show. Driving the firmware's own panel gets all of them for the cost of the protocol code. The emulated hardware gained two small hooks for it, LED latches out and pot values in (`vendor/gearmulator`, listed by `python3 scripts/vendor-diff.py`).

## Presets and takes

A preset is the temporary performance: its common block, both parts and both patches, read by one RQ1 per block. VERIFIED: `src/protocol.test.ts` captures a performance, selects another, writes the first back by DT1 and reads it back unchanged. Presets are kept in `localStorage` through defuss-store with validated persistence and export as DT1 messages to the temporary area.

A take records every message the page sends, with its time, and starts from the performance captured when recording began. The render worker boots a second LT-8000 on the same firmware, sends that performance, settles for 1.5 s, then plays the take into a WAV file. VERIFIED: `browser_check.py` recorded three notes and rendered them to a non-silent 44.1 kHz WAV.

## Demos

The Demos view lists one player per take of `demo/best-of.json`: the free firmware's demo songs, then short phrases on its patches and performances by category. Each plays its recording from `demos/songs/` or `demos/patterns/`, named after the take's id. Starting one stops the one before, and leaving the view stops it. The recordings are jp8000-firmware-oss renders on the bundled free image, copied from its best-of folder. VERIFIED: all 47 match the hashes its `docs/renders.json` records for image 2bdf6549 (2026-12-07). VERIFIED: `src/site.test.ts` finds a recording for every take and a take for every recording; `browser_check.py` plays a song, seeks 40 s into it, starts a phrase and checks the song stopped.

Why recordings rather than playing the takes live, as `demo/` does: a recording starts at once, without booting the firmware or an audio worklet, and leaves the instrument above untouched. The cost is 18 MB of MP3 in the repository. `make start` serves byte ranges, so the players can seek.

## Built with

defuss-shadcn knobs, sliders, buttons, cards, tables and form controls; defuss-query and defuss-morph for DOM updates; defuss-dom-router for the views (hash mode, so any static server works); defuss-store for preferences and the preset library.

## What it leaves out

The ribbon controller's strip and the pedal inputs are not on the page. The ribbon's RELATIVE and HOLD buttons are, and work.

## Privacy

A firmware image you load stays in this browser (IndexedDB) and is never uploaded. Presets and preferences stay in `localStorage`. Rendering runs in a worker on your machine.

## Check it

`python3 docs/lt8000/browser_check.py output/e2e [--firmware input/jp8000.bin]` drives every view and the panel in Chromium; `make e2e` runs it. Results land in `output/e2e/jp8000-site.json`, with the rendered take and the exported presets.
