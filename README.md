# defuss-va-synth

Play a JP-8000 or Virus B from its own firmware in a browser. The TypeScript host runs the emulated board in WebAssembly and compiles guest DSP instructions to Wasm at runtime. Both engines, the demo and their buildable sources ship in this archive.

## Play

1. Unzip the project. From the directory containing this file run `node scripts/serve.mjs` with Node 24.
2. Open `http://127.0.0.1:4173/demo/`. Choose a raw flash image or its ZIP, then enable audio.
3. Play the on-screen keys, the computer keyboard, a MIDI keyboard or a two-bar test phrase. Choose the phrase above its steps: Night Transit, an original trance phrase and an original Eurodance phrase, or Beethoven's Ode to Joy as trance and Grieg's In the Hall of the Mountain King as Eurodance. A phrase sets its tempo and loads presets that suit it on the selected instrument. Start audio asks the browser for MIDI access; then choose the input and its channel, or Omni. Each layer's Program dropdown lists the 128 program names read from the loaded image; the caret buttons step through them, before or after Start audio. Knobs set modulation, velocity and levels. The envelope view shows the program's amp envelope, and dragging it edits the playing sound. Single, Split and the rack size can change while audio runs; the instruments then restart in the new setup. Export WAV renders stereo PCM in a separate worker and includes the release tail.

The JP-8000 timing selector offers the cycle interpreter reference and the stock Gearmulator desktop optimizer reference. Both settings execute generated Wasm.

The demo recognizes these exact flash revisions locally. Each decompressed image is 524,288 bytes.

| Instrument | SHA-256 | Native rate |
|---|---|---:|
| Roland JP-8000 v1.05 | `d2c7f2ccf457553c5c05b2095a187f700e481c67a4bbde1ef793f5241f7d3061` | 88,200 Hz |
| Access Virus B 4v9 | `7cced72a1465feca71163117934082386da5799eedd48150be2fa6e00962242f` | 46,875 Hz |

Several instruments can play at once: open one `VaSynth` per instrument on the same AudioContext and connect their outputs. Each instance renders in its own worker thread. The demo's Rack setting does this for up to eight modules of the loaded instruments. Its Split mode, the default, plays two modules of the selected instrument from one keyboard, each with its own preset: a bass below the split point and a lead above it. The test phrase then plays its bass line on the lower layer and its melody over pad chords on the upper layer.

Lookahead controls how many rendered frames can wait in shared memory. At 48 kHz, 2,048 frames hold 42.7 ms of audio. The diagnostics count lost output frames. A WAV export is independent of playback deadlines. See [measurements and limitations](VERIFICATION.md).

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

Live startup can be cancelled with `AbortSignal`. Set `prerollFrames` explicitly when matching live and offline initial conditions. Offline opens at the board's first frame by default. Offline parity qualification bypasses the converter by requesting the native sample rate. Program changes and CC automation are available through MIDI. Full firmware-state snapshots, external audio input, JP-8080 rack and Nord Lead 2X have no qualification in this release.

## Use in defuss-daw

The optional adapter for defuss-daw 0.2.2 adds a VA instrument per track, firmware relinking, program and CC automation, live note preview and stereo stem export. Lumen Relay is a 136 BPM example with a JP lead, JP pad and FluidSynth kick. The complete mix, isolated lead and editable projects are in [the DAW integration](integration/defuss-daw/README.md).

## Build and verify

The prebuilt demo needs only Node. Source builds use Bun 1.3.10, Node 24.22.3 and TypeScript 5.9.3. Use a Python virtual environment for browser tests.

```sh
bun install --frozen-lockfile
bun run build
python3 -m pip install playwright==1.62.0
python3 -m playwright install chromium
make verify
```

Set `CHROMIUM=/absolute/path/to/chromium` for an installed browser executable. Put your flash images, raw or zipped, into `firmware/` and run `make firmware`; it copies the supported ones into `input/`. Neither folder is published. `make bench` then times the native-rate scores and checks each PCM digest against its native receipt. The verification creates a fresh package consumer, constructs both Wasm engines, then exercises the served demo and the real AudioWorklet. With firmware it also checks every native control render, note pitch and level, live playback and an eight-module rack. See [the oracle](native/oracle/README.md) and [verification](VERIFICATION.md).

To rebuild the engine binaries, activate Emscripten 5.0.4 with CMake and Ninja on PATH and run `python3 scripts/build-engines.py`, followed by `bun run build`. The script builds the vendored source tree in `vendor/gearmulator`; `python3 scripts/vendor-diff.py` lists its changes against the included pristine archive. Native-source identifiers are in [sources.lock.json](vendor/sources.lock.json). See [architecture](ARCH.md) for deployment headers, scheduling, JIT scope and the data path.

The distribution carries GPL-3.0 and component-specific notices. Firmware is supplied at run time. License texts and notices are in [LICENSE](LICENSE), [THIRD_PARTY.txt](THIRD_PARTY.txt) and [demo asset notices](demo/assets/third-party.txt).
