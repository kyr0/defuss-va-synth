# defuss-va-synth

Play a JL8000, Virus B, defuss LS-101 or defuss LA-303 in a browser or render it offline. The JL8000 and Virus B compile guest DSP instructions to WebAssembly at runtime. The LS-101 and LA-303 execute their own open controller ROMs and model their analog circuits.

## defuss LA-303

`make docs` and `make start` serve it at `http://127.0.0.1:4173/docs/la303/`. Select a sound and a pattern and press Run/Stop. The 24 sounds come from the factory presets, six each for Trance, Techno, Eurodance and Industrial; the 222 original patterns span 30 styles of Trance, Techno, House, Eurodance, Electro, Breaks and Hardcore (`LA303_PATTERNS`). The physical panel has pitch and time entry, accents, slides, seven track positions and two pattern sections. The site includes local user presets and a stereo WAV export. In code, open either factory with `model: 'la303'`. [Instrument and API](docs/la303/README.md)

VERIFIED: live and offline sessions can run either the bundled 2,048-byte libre image or a supplied image on the emulated NEC controller. Its three battery-backed RAM chips hold the pattern and track data. The source tree includes the C firmware, a native-instruction compiler, the board and analog model, and a disassembler for the original ROM. [Board and build](native/la303/engine/README.md) · [Compatibility measurements](VERIFICATION.md#defuss-la-303)

The project host and the LA-303 and LS-101 controller firmware use GPL-3.0-only. The LA-303 circuit and board bundle uses AGPL-3.0-only and includes a BSD-3-Clause CPU core. The engine's complete source and build are in this repository: [native/la303](https://github.com/kyr0/defuss-va-synth/tree/main/native/la303) and [vendor/lemus-tb303](https://github.com/kyr0/defuss-va-synth/tree/main/vendor/lemus-tb303). [Third-party notices](THIRD_PARTY.txt)

`la303Midi(data, channel)` adapts one Web MIDI message for `send()`: notes and controllers pass, and the clock, Start, Continue and Stop bytes reach the engine, which follows them after `la303Command('sync', 1)`.

```ts
import { OfflineVaSynth, LA303_PRESETS, la303Patch, la303Pattern, la303Command } from 'defuss-va-synth';

const bass = await OfflineVaSynth.open({ model: 'la303', sampleRate: 48000 });
try {
  const p = LA303_PRESETS[0];
  bass.render(4800); // settle the power-on scan
  for (const control of la303Patch(p.patch)) bass.send(control);
  bass.send(la303Pattern(0, 0, 0, p.steps, p.triplet));
  bass.send(la303Command('tempo', p.bpm));
  bass.send(la303Command('run', 1));
  const { left, right } = bass.render(96000);
  console.log(left.length, right.length);
} finally {
  bass.close();
}
```

## defuss LS-101

The LS-101 is a monophonic analog model: an oversampled voice driven by a 2 KiB controller program for an 80C49 CPU, emulated in the same WebAssembly module. The controller is open C (`native/ls101/controller.c`), compiled to the ROM image `firmware/ls101.bin` by `make ls101-rom`; `make ls101-engine` links the engine. VERIFIED: both builds reproduce the tracked image and engine byte for byte (`tests/ls101/build.test.ts`). `make docs` and `make start` serve the instrument at `http://127.0.0.1:4173/docs/ls101/`; in code, open either factory with `model: 'ls101'`. [Instrument and API](docs/ls101/README.md) · [Controller and its interface](native/ls101/README.md) · [Measurements](VERIFICATION.md#defuss-ls-101)

## Play

1. Unzip the project. From the directory containing this file run `node scripts/serve.mjs` with Node 24.
2. Open `http://127.0.0.1:4173/demo/`. The JL8000 and the Virus B start with their bundled free firmware: enable audio, then play the keyboard, the test phrase or the JL8000 firmware's best-of. Load .bin takes your own 512 KiB flash image, such as an original vendor or Access ROM or an OSS JL8000 or Vaccine B build.
3. Play the on-screen keys, the computer keyboard, a MIDI keyboard or a two-bar test phrase. Choose the phrase above its steps: Night Transit, an original trance phrase and an original Eurodance phrase, or Beethoven's Ode to Joy as trance and Grieg's In the Hall of the Mountain King as Eurodance. A phrase sets its tempo and loads presets that suit it on the selected instrument. Start audio asks the browser for MIDI access; then choose the input and its channel, or Omni. Each layer's Program dropdown lists the 128 program names read from the loaded image; the caret buttons step through them, before or after Start audio. Knobs set modulation, velocity and levels. The envelope view shows the program's amp envelope, and dragging it edits the playing sound. Single, Split and the rack size can change while audio runs; the instruments then restart in the new setup. Export WAV renders stereo PCM in a separate worker and includes the release tail.

The JL8000 timing selector offers the cycle interpreter reference and the stock Gearmulator desktop optimizer reference. Both settings execute generated Wasm.

The demo recognizes these exact flash revisions locally. Each decompressed image is 524,288 bytes.

| Instrument | SHA-256 | Native rate |
|---|---|---:|
| Original vendor JL8000 v1.05 | `d2c7f2ccf457553c5c05b2095a187f700e481c67a4bbde1ef793f5241f7d3061` | 88,200 Hz |
| Access Virus B 4v9 | `7cced72a1465feca71163117934082386da5799eedd48150be2fa6e00962242f` | 46,875 Hz |
| Free JL8000 firmware (bundled) | `b24e3e3c7e38c814ce9a2114e2f5564233fe838e6963791b5a8b9697ad3b7a26` | 88,200 Hz |
| Free Vaccine B firmware (bundled, the Virus B's default) | `39c3c847c58dcc02719bfb8589de782d6f9b183eb1705ee6d80c960896013e0a` | 46,875 Hz |

The API rejects any other image unless you set `allowUnverifiedFirmware: true`. That flag boots a 512 KiB image with an unlisted hash, such as a rebuilt firmware, as the `model` you name. An image with a listed hash must still match `model`. VERIFIED: a test boots the JL8000 image with one padding byte changed only when the flag is set, and the result renders bit-identically to the original.

`firmware/jp8000-free.bin` is a JL8000 firmware built by jl8000-firmware-oss under GPL-3.0-or-later, with its own presets, demo songs and DSP microcode. `firmware/vaccine-b-free.bin` is a Virus B firmware built by vaccine-b-firmware-oss under GPL-3.0-or-later, with its own clean-room DSP program and presets ([firmware/README.md](firmware/README.md)). `describeFirmware()` returns an image's SHA-256 and, for a listed one, its instrument and release. The demo loads both free images at start, and on a free image the test phrases choose from that firmware's own presets. Load .bin adds a file, and the Firmware select switches between loaded images; while audio runs, the instruments restart with the chosen one. An unlisted image boots as the selected instrument with `allowUnverifiedFirmware`, and the page marks it unverified. With the JL8000 selected, the best-of section plays 45 demo patterns and two demo songs of the free firmware live, each on a module of its own, so the keyboard's layers keep their presets. `make best-of` rebuilds `demo/best-of.json` from a jl8000-firmware-oss checkout (`JP8000_OSS`), measuring each take's gain on the bundled image. VERIFIED: `demo/browser_check.py` plays a best-of pattern to its end, stops a song, and boots an unverified image in Chromium.

Several instruments can play at once: open one `VaSynth` per instrument on the same AudioContext and connect their outputs. Each instance renders in its own worker thread. The demo's Rack setting does this for up to eight modules of the loaded instruments. Its Split mode, the default, plays two modules of the selected instrument from one keyboard, each with its own preset: a bass below the split point and a lead above it. The test phrase then plays its bass line on the lower layer and its melody over pad chords on the upper layer.

Lookahead controls how many rendered frames can wait in shared memory. At 48 kHz, 2,048 frames hold 42.7 ms of audio. The diagnostics count lost output frames. A WAV export is independent of playback deadlines. See [measurements and limitations](VERIFICATION.md).

## The JL8000 site

`docs/jl8000` is a website of the JL8000's front panel that plays on the instrument's own firmware: every knob, slider, button, LED and the display, with a performance keyboard, Web MIDI input, presets with `.syx` export and import, and offline rendering of a recorded take to WAV. Its Demos view plays MP3 recordings of the free firmware's demo songs and sound phrases. `make docs` builds it and `make start` serves it at `http://127.0.0.1:4173/docs/jl8000/`; `docs/index.html`, at `/docs/`, links to it and to `docs/vaccine_b`, the [defuss Vaccine B](docs/vaccine_b/README.md): a 1999 virtual analog desktop synthesizer's panel, played on its bundled free firmware or a ROM you supply, with the same keyboard, MIDI input, presets and offline rendering. VERIFIED: `docs/jl8000/browser_check.py`, part of `make e2e`, drives every view and the panel in Chromium. [Its page](docs/jl8000/README.md) explains how it drives the emulated panel.

## Use from TypeScript

Serve the contents of `dist/` together. Point `assetBase` at that directory when a bundler moves the application entry point. In a plain ES module, import from `./dist/index.js`. For package consumers the entry point is `defuss-va-synth`.

```ts
import { VaSynth, OfflineVaSynth, identifyFirmware } from './dist/index.js';

const firmware = new Uint8Array(await file.arrayBuffer()); // an extracted flash image
const model = await identifyFirmware(firmware);
const assetBase = new URL('./dist/', import.meta.url);
const context = new AudioContext();
await context.resume(); // call from a user gesture
const synth = await VaSynth.open({ context, firmware, model, assetBase, latencyFrames: 2048 });
synth.output.connect(context.destination);
await synth.send(Uint8Array.of(0x90, 60, 100));
await synth.scheduleTimed([{ time: context.currentTime + 0.6, bytes: Uint8Array.of(0x80, 60, 0) }]);
// When playback ends
await synth.close();
await context.close();
```

```ts
const session = await OfflineVaSynth.open({ model, firmware, assetBase, sampleRate: 48000 });
try {
  session.schedule([
    { frame: 144000, bytes: Uint8Array.of(0x90, 57, 100) },
    { frame: 180000, bytes: Uint8Array.of(0x80, 57, 0) },
  ]);
  const { left, right } = session.render(240000);
  console.log(left.length, right.length, session.stats());
} finally {
  session.close();
}
```

`send` accepts channel-voice bytes with running status or framed SysEx. `schedule` accepts complete messages in integer output frames. `scheduleTimed` uses absolute AudioContext seconds live and seconds since frame zero offline. The frame queue preserves submission order at equal timestamps. `clear` removes pending MIDI. Use note-offs or all-notes-off to release sounding notes. A live call returns a promise once the producer accepts it. Firmware, instrument and sample rate belong to the instance.

The instrument's MIDI out reaches the page too: assign `synth.onmidiout` live, or call `session.takeMidiOut()` offline, for whole messages in render order. What a live instrument sent before a listener was set, during `open()`'s preroll for example, is delivered when one is. The JL8000 engine sends its display and LED latches there as SysEx with manufacturer ID 0x7D, and takes panel buttons and pots the same way (`src/jl8000/protocol.ts` encodes both). VERIFIED: `tests/panel.test.ts` reads the display and LEDs, presses PERFORM/PATCH and moves the cutoff pot through the public offline API.

Live startup can be cancelled with `AbortSignal`. Set `prerollFrames` explicitly when matching live and offline initial conditions. Offline opens at the board's first frame by default. Offline parity qualification bypasses the converter by requesting the native sample rate. Program changes and CC automation are available through MIDI. Full firmware-state snapshots, external audio input, JP-8080 rack and Nord Lead 2X have no qualification in this release.

## Use as producers in defuss-audio-processors

`INSTRUMENTS` gives each instrument the shape [defuss-audio-processors](https://github.com/kyr0/defuss-audio-processors) gives its processors: a `spec`, `render` and `live`. `jl8000`, `vaccineB`, `ls101` and `la303` name the same objects. A host that plays those processors can play these as producers, with MIDI and parameters in and stereo out. The spec is a generator (`inputs: 0`, `outputs: 2`). Its `params` have the fields of that package's `ParamSpec`: whole numbers from `min` to `max`, a `default` and, for a choice, `values`. Each also has a `label`. Offline, `render` returns `[left, right]`. Its `events` take that package's `ParamEvent` and `ResetEvent`, and `midi` takes whole messages on output frames. Live, `node` is the stereo output and `receive(data, time)` takes the bytes and `performance.now()` time of a MIDI cable. `set(name, value)` moves a parameter.

```ts
import { INSTRUMENTS } from 'defuss-va-synth';

const la303 = INSTRUMENTS.la303;
const [left, right] = await la303.render({
  sampleRate: 48000, frames: 96000, tail: 0.5,
  params: { cutoff: 40, resonance: 100 },
  events: [{ frame: 48000, param: 'cutoff', value: 90 }],
  midi: [{ frame: 0, bytes: Uint8Array.of(0x90, 45, 110) }, { frame: 24000, bytes: Uint8Array.of(0x80, 45, 0) }],
});

const live = await la303.live(context, { params: { cutoff: 40 } });
live.node.connect(context.destination);
live.receive(Uint8Array.of(0x90, 45, 110), performance.now() + 50);
live.set('cutoff', 90);
console.log(await live.values());
```

| Model | Parameters | Sent as | Value after open | Firmware |
|---|---|---|---|---|
| `jp8000`, defuss JL8000 | 59: each patch byte from the LFO 1 waveform to the oscillator shift, and the key mode | DT1 to both patches | `default`: the bundled free image's power-on performance | bundled free image, or `firmware` |
| `virus-b`, defuss Vaccine B | 197 single parameters of pages A and B | the edit buffer's parameter change | the image's power-on program: read it with `values()` | bundled free image, or `firmware` |
| `ls101`, defuss LS-101 | 30 panel controls | CC | `default`, applied at open | built in |
| `la303`, defuss LA-303 | 8 knobs | panel SysEx | `default`, applied at open | built in, or a 2,048-byte `firmware` |

- A message from a cable moves onto channel 1, so notes play whatever channel they come on. `channel` picks another one, and `0` keeps each message's own channel. The LS-101 and the LA-303 sequencers follow the real-time bytes F8, FA, FB and FC. The JL8000 and Vaccine B engines drop them. Anything the instrument does not take is dropped rather than thrown.
- On the LA-303, `overlap` decides what a note that starts while another sounds does. `'retrigger'` is the default, as on its site (see [defuss LA-303](#defuss-la-303)).
- A `ResetEvent` sends all notes off and all sound off (CC 123 and 120) on the instrument's channel, or on all 16 with `channel: 0`.
- A parameter value is rounded and clamped to its range, as that package's modules clamp theirs. An unknown name or a value that is not finite throws.
- `values()` reads every parameter back from the JL8000 or the Vaccine B. VERIFIED: the JL8000 answers each request after 210 to 360 ms. On the LS-101 and the LA-303 it returns what was set.
- `instrument.messages(name, value)` returns the MIDI that sets a parameter, for a host that records or sends MIDI itself.

Why a facade over `VaSynth` rather than modules for that package's rack: the JL8000 and the Vaccine B emulate their CPUs in a Worker of their own, which the rack's single AudioWorklet node cannot host. An AudioNode output, frame-stamped MIDI and parameters by name are what both packages already share. VERIFIED: `tests/instrument.test.ts` renders every model offline and reads the JL8000 and Vaccine B parameters back from the engines. `tests/instrument/browser_check.py` plays the packed library live in Chromium, where a note timed 400 ms ahead is silent 200 ms later and sounds 700 ms later. The Vaccine B checks need your image in `input/`.

## Use in defuss-daw

The optional adapter for defuss-daw 0.2.2 adds a VA instrument per track, firmware relinking, program and CC automation, live note preview and stereo stem export. Lumen Relay is a 136 BPM example with a JP lead, JP pad and FluidSynth kick. The complete mix, isolated lead and editable projects are in [the DAW integration](integration/defuss-daw/README.md).

## JL8000 firmware analysis

The open-source JL8000 firmware lives in its own repository, jl8000-firmware-oss, and its images boot here with `allowUnverifiedFirmware: true`. `re/jp8000` holds the analysis it starts from. An instrumented emulator records which code the firmware runs. `make re-jp8000` turns those traces into the `symbols.txt` and `facts.txt` that repository's disassembler reads, written to `output/re/jp8000/`. It uses that repository's disassembler through `JP8000_OSS`. See [the analysis](re/jp8000/README.md).

## Build and verify

The prebuilt demo needs only Node. Source builds use Bun 1.3.10, Node 24.22.3 and TypeScript 5.9.3. Use a Python virtual environment for browser tests.

```sh
bun install --frozen-lockfile
bun run build
python3 -m pip install playwright==1.62.0
python3 -m playwright install chromium
make verify
```

VERIFIED: packing or publishing, with npm or bun, runs the same build first (`prepack`), so the package carries a `dist/` built from its own `src/`.

Set `CHROMIUM=/absolute/path/to/chromium` for an installed browser executable. Put your flash images, raw or zipped, into `firmware/` and run `make firmware`; it copies the supported ones into `input/`. Your images in either folder are neither tracked nor published; of `firmware/`, only the bundled open images (`jp8000-free.bin`, `vaccine-b-free.bin`, `ls101.bin`, `la303.bin`) and their page are. `make bench` then times the native-rate scores and checks each PCM digest against its native receipt. The verification creates a fresh package consumer, constructs both Wasm engines, then exercises the served demo and the real AudioWorklet. With firmware it also checks every native control render, note pitch and level, live playback and an eight-module rack. See [the oracle](native/oracle/README.md) and [verification](VERIFICATION.md).

To rebuild the engine binaries, activate Emscripten 5.0.4 with CMake and Ninja on PATH and run `python3 scripts/build-engines.py`, followed by `bun run build`. The script builds the vendored source tree in `vendor/gearmulator`; `python3 scripts/vendor-diff.py` lists its changes against the included pristine archive. Native-source identifiers are in [sources.lock.json](vendor/sources.lock.json). See [architecture](ARCH.md) for deployment headers, scheduling, JIT scope and the data path.

The distribution carries GPL-3.0 and component-specific notices. Firmware is supplied at run time. License texts and notices are in [LICENSE](LICENSE), [THIRD_PARTY.txt](THIRD_PARTY.txt) and [demo asset notices](demo/assets/third-party.txt).
