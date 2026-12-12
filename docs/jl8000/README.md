# The JL8000 in your browser

This site shows the JL8000's front panel and plays it on the instrument's own firmware, emulated in WebAssembly. Every knob, slider, button, LED and the 16×2 display work as on the hardware. On top of the panel the site adds a performance keyboard, Web MIDI input, presets kept in the browser with `.syx` export and import, and offline rendering of a recorded take to WAV. A Demos view plays MP3 recordings of the free firmware's demo songs and sound phrases.

## Run it

```sh
make docs     # builds docs/jl8000/app.js, app.css, render-worker.js and lib/ (gitignored)
make start    # serves it at http://127.0.0.1:4173/docs/jl8000/
```

`make docs` needs a built library (`bun run build`, which it runs first) and copies the library's worker, worklet, JL8000 engine and the bundled free firmware into `lib/`. The folder then serves as a static site. On a host that cannot send the COOP and COEP headers, such as GitHub Pages, `docs/coi.js` adds them through a service worker that covers every site under `docs/`.

## How it works

The page does not imitate the panel's behavior. It drives the emulated board's own panel hardware, so the firmware decides what each control does and what the display shows.

```mermaid
flowchart LR
    P["panel components<br/>panel.tsx"] -->|"button / pot SysEx 0x7D"| E["JL8000 firmware<br/>in the render worker"]
    K["keys, lever, Web MIDI"] -->|"notes on the Remote Control channel"| E
    E -->|"display, CG RAM, LED latches"| P
    E -->|"DT1 replies to RQ1"| S["knob positions,<br/>presets, takes"]
    S -->|"DT1 to the temporary performance"| E
```

- Buttons and pots go to the emulated panel scan and A/D converter as the emulator's remote SysEx, manufacturer 0x7D. VERIFIED: `tests/panel.test.ts` toggles PERFORM/PATCH by its switch code and reads a cutoff value from the display while SHIFT/EXIT is held.
- The display arrives as its 40-byte character memory and 8 custom glyphs, and is drawn dot for dot from the character ROM (`src/lcd.ts`), green dots on black as on the instrument (the `NEGATIVE` colours; the Vaccine B site draws `POSITIVE`, dark on yellow-green). The LEDs arrive as the panel's latch bytes. The library's `src/jl8000/protocol.ts` maps them to LED numbers by the matrix of jl8000-firmware-oss. VERIFIED: in a probe, the LFO 1 waveform LEDs stepped through latch 18 bits 3 to 5 as the button was pressed.
- Notes go out on MIDI channel 15, which the page sets as the firmware's Remote Control channel, so key mode, split, arpeggiator and RPS apply as on the instrument's own keys. VERIFIED: in a probe, a note on channel 15 was silent until that channel was set, then sounded and came back on MIDI out as a key.
- Web MIDI is on by default. POWER asks the browser for MIDI access once, and from then on every connected input plays on any channel, routed like the instrument's own keys; program changes select performances. Firmware & MIDI narrows that to one input, one channel or none. VERIFIED: `browser_check.py` plays a stand-in keyboard right after power-on without any setup, then sets it to None and hears nothing.
- Knobs and sliders show the selected sound: the page reads by RQ1 the bytes of the patch the knobs show (`KNOB_BYTES`) and common, and moves them as each block arrives. The firmware answers one request per reply tick, every 140 ms, and reads the data a tick after it takes the request, so VALUE and the number buttons ask for both patches and common with the press itself, all at once: the firmware queues them and answers common one tick after the last patch instead of two. VERIFIED: in Chromium on the original firmware, TEMPO, the only control common moves, now settles about 0.6 s after the press instead of up to 0.94 s. The patch has loaded before that read: VERIFIED, `protocol.test.ts` and 28 of 28 presses in Chromium on both firmware images. Other presses ask when the display changes. VERIFIED: `browser_check.py` measures three changes on every run (median below 450 ms; about 0.3 s on this machine, 0.45 s when the new performance selects the other part; it was 0.5 s when the page asked after the display change).

Why this design: rebuilding the panel's logic in the page would mean reimplementing the firmware's menus, modes, arpeggiator and motion control, and every gap would show. Driving the firmware's own panel gets all of them for the cost of the protocol code. The emulated hardware gained two small hooks for it, LED latches out and pot values in (`vendor/gearmulator`, listed by `python3 scripts/vendor-diff.py`).

## Presets and takes

A preset is the temporary performance: its common block, both parts and both patches, read by one RQ1 per block. VERIFIED: `src/protocol.test.ts` captures a performance, selects another, writes the first back by DT1 and reads it back unchanged. Presets are kept in `localStorage` through defuss-store with validated persistence and export as DT1 messages to the temporary area.

A take records every message the page sends, with its time, and starts from the performance captured when recording began. The render worker boots a second JL8000 on the same firmware, sends that performance, settles for 1.5 s, then plays the take into a WAV file. VERIFIED: `browser_check.py` recorded three notes and rendered them to a non-silent 44.1 kHz WAV.

## Demos

The Demos view lists one player per take of `demo/best-of.json`: the free firmware's demo songs, then short phrases on its patches and performances by category. Each plays its recording from `demos/songs/` or `demos/patterns/`, named after the take's id. Starting one stops the one before, and leaving the view stops it. The recordings are jl8000-firmware-oss renders on the bundled free image, copied from its best-of folder. VERIFIED: all 47 match the hashes its `docs/renders.json` records for image 2bdf6549 (2026-12-07). VERIFIED: `src/site.test.ts` finds a recording for every take and a take for every recording; `browser_check.py` plays a song, seeks 40 s into it, starts a phrase and checks the song stopped.

Why recordings rather than playing the takes live, as `demo/` does: a recording starts at once, without booting the firmware or an audio worklet, and leaves the instrument above untouched. The cost is 18 MB of MP3 in the repository. `make start` serves byte ranges, so the players can seek.

## Code layout

The page is TSX function components on defuss-morph's JSX runtime. `src/controls.tsx` holds the panel's knob, slider, button, LED column and section, `src/panel.tsx` arranges them into the face and handles their events in one place, and `src/views.tsx` holds this site's views. `docs/shared/` holds what both instrument sites use: the keyboard and lever, the MIDI input, the header, the Presets and Record & render views, the firmware setting and the router. `src/main.tsx` renders all of it once and wires the engine to it; `src/sync.ts` keeps the knobs on the selected sound.

The instrument is rendered once and then updated in place, where a store change re-renders the views' changing parts through `<Reactive>`. Why not re-render the panel: defuss-shadcn adds each knob's dial to the rendered knob, which a morph of the panel's markup would remove, and the LEDs change far more often than a morph of its 752 elements is cheap. VERIFIED: `browser_check.py` passes on the components, and a probe (2026-12-09) measured the same panel geometry as before the move to TSX.

## Built with

defuss-shadcn knobs, sliders, buttons, cards, tables and form controls; defuss-morph for the components and DOM updates; defuss-dom-router for the views (hash mode, so any static server works); defuss-store for preferences and the preset library.

## What it leaves out

The ribbon controller's strip and the pedal inputs are not on the page. The ribbon's RELATIVE and HOLD buttons are, and work.

## Privacy

A firmware image you load stays in this browser (IndexedDB) and is never uploaded. Presets and preferences stay in `localStorage`. Rendering runs in a worker on your machine.

## Check it

`python3 docs/jl8000/browser_check.py output/e2e [--firmware input/jp8000.bin]` drives every view and the panel in Chromium; `make e2e` runs it. Results land in `output/e2e/jp8000-site.json`, with the rendered take and the exported presets.
