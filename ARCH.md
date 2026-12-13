# Architecture

The browser allocates a dedicated worker per instrument. For firmware models the worker owns the Emscripten instance, DSP state, MIDI heap, compiler and sample-rate converter. The AudioWorklet owns the consumer cursor of a fixed-capacity ringbuf.js PCM queue. Offline rendering calls the same session and resampler directly.

```mermaid
flowchart TD
  U["UI or DAW"] -->|MIDI| W["Render worker"]
  W --> H["LS-101 controller ROM and oversampled voice"]
  W --> T["LA-303 uCOM-43 and board"]
  T --> V["LA-303 analog voice"]
  V --> R
  H --> D["Half-band decimator"]
  D --> R
  W --> J["Guest DSP JIT"]
  J --> P["Native-rate device PCM"]
  P --> S["Streaming sinc converter"]
  S --> R["Shared stereo FIFO"]
  R --> A["AudioWorklet"]
  A --> O["AudioContext"]
```

## defuss LA-303

VERIFIED: one standalone WASM module owns the NEC uCOM-43 core, its board, the tempo clock and the circuit solver. Each output sample advances board time. The controller reads the panel and RAM through its real ports. Its pitch DAC, gate, accent and slide lines drive the circuit. Direct MIDI performance also drives the modeled voice so a DAW can play a note without editing a pattern. Switching ROMs uses the same instruction decoder and wiring.

Why a controller program on an emulated uCOM-43 rather than a sequencer written in TypeScript: the pattern and track memory, the panel gestures and their timing then follow from the same pins and RAM as on the original board, and the same module can run the original image as a differential reference. VERIFIED: that reference reproduced its own captures in 202/202 scenarios and a blank ROM in none (`evidence/la303-oracle-controls.json`), so a libre-ROM mismatch measures the firmware, not the board model.

VERIFIED: the host encodes a pattern as two rows of sixteen nibbles in the 3,072-nibble battery RAM. Both the browser and the offline API address the same bytes. Live rendering uses the shared worker and AudioWorklet. Each instance has its own RAM, control state and voice. The browser holds a selected private ROM in memory and stores user presets and battery data locally. The site's footer links the engine's source in this repository on GitHub.

## defuss LS-101

The live worker and the offline factory instantiate the same freestanding WebAssembly module: the voice (`native/ls101/voice.c`), an MCS-48 CPU (`vendor/mcs48`, BSD-3-Clause) and its board (`native/ls101/board.cpp`), which run the 2 KiB image `firmware/ls101.bin` at 400 kHz. The board latches the panel matrix at each P2 write; the program's keyboard, range and random DACs, gate and clock reset drive the voice, which runs at twice the output rate into a half-band decimator. `native/ls101/driver.h` turns MIDI and panel commands into contacts and taps on that board.

Why a real ROM on an emulated CPU, where the voice could run a controller written in C: the image can be compared pin for pin and byte for byte of RAM with the original vendor's ROM on the same board emulation (`make ls101-oracle`), which a reimplementation in C cannot be, and the image is a program for the hardware's own CPU type; no physical board has run it yet (`native/ls101/README.md`). An earlier controller in C was dropped for that reason.

Why a voice of our own, calibrated against the reference's output, rather than linking the Lemus voice: the engine stays GPL-3.0-only instead of AGPL-3.0, and it renders faster. `native/ls101/calibration.h` holds the fitted laws (cutoff, key follow, envelope times, levels, LFO); `voice.c` holds the structural findings, such as the filter's hard-kneed saturation, the VCA threshold and the pulse's coupled DC. VERIFIED: it rendered 100 times real time at 48 kHz against 9 times for a build with the Lemus voice on the development machine (2026-12-11), and it meets 281 of 285 audio cases against the reference running the original ROM (`VERIFICATION.md`).

Why `dist/firmware-host.js` is a separate bundle from `dist/index.js`: the JL8000 and Virus B release receipts pin the exact bytes of the firmware host (`scripts/check-release.mjs`), so LS-101 changes to the public entry leave them valid. VERIFIED: `dist/firmware-host.js` is byte-identical to the `dist/index.js` the receipts qualified.

## Execution

The JL8000 runs its H8 board and four ESP chips. The compiler (`src/jit/esp.ts`) turns each chip's two 384-step programs into one Wasm function per sample frame. Generated functions read the board's own memory. The accumulators and their three-step pipeline stay in Wasm locals. A value is reduced to 30 bits only where something reads it, because that reduction commutes with 32-bit addition. An IRAM entry that the frame has already stored or loaded is reused from a local instead of loaded again. Unsupported control flow runs through the chip interpreter.

The firmware edits coefficients far more often than program structure, but only a few words change. The engine counts coefficient-only edits per program word (`ESP::programChanged`). A word without edits gets its coefficient as a constant: a zero coefficient removes the multiply, and a power of two becomes a shift. An edit to such a word recompiles the chip, and from then on that word reads its coefficient from program memory. After any rewrite the exact interpreter runs until the program has been quiet for 32 frames; uploads during boot then cost far fewer short-lived compiles. A 24-bit sign extension on the multiplier input is left out, because every IRAM and GRAM writer stores clamped, sign-extended or masked 24-bit values.

The external-RAM transaction state machine is scheduled at compile time. The compiler simulates its control state over two frames from the live state and emits code only for the cycles that start, accumulate, latch or commit a transaction. Each frame function checks its predicted entry state and otherwise runs a generic variant that calls the original C++ method on every cycle that can change ERAM state. An inline per-cycle state machine was measured and was slower than those calls.

The board loop advances the ASICs only from the microcontroller cycle at which a DSP sample completes. The H8 timers and serial transmitter tick only when a compare match, overflow or transmit event is due. A register access first catches them up to the end of the previous instruction, so increments that span skipped ticks add up the same. Between events, H8 instructions run back to back without the per-instruction peripheral calls.

VERIFIED: These measurements are from the JP score, interleaved against the previous build:

| Change | Effect |
|---|---|
| Constant coefficients | about 10% faster |
| 32-frame compile delay instead of 3 | about 10% faster; 96 and 256 frames measured the same |
| One 384-step function instead of four 96-step segments | about 10% faster; four segments had measured 15% faster before the other changes |
| Event-driven timers | 9% faster |
| Back-to-back H8 instructions | 3% faster |
| No 24-bit operand extension | about 10% faster generated code |

VERIFIED: These alternatives measured no faster and were dropped:

- removing products that no step observes (V8 already discards unused arithmetic)
- a mirrored IRAM that avoids index wrapping (the doubled stores cost more than they saved)
- dropping stores that the same frame overwrites
- a branch-based saturation
- loading the IRAM base from memory
- a device-page table in front of the H8 memory map
- running the ESP frames in batches of 16 samples

The Virus B runs the Osirus board and DSP56300. A region compiler (`src/jit/dsp563.ts`) emits the interpreter's instruction semantics inline as Wasm. Once a PC has run 64 times, the C++ fast loop asks for a region there. A region is up to 24 basic blocks reachable from that PC through static jumps, `JSR`/`RTS` and DO-loop back edges. A block that another live region already holds is not compiled again; control continues into that region with a Wasm tail call. The data, address, stack and status registers stay in Wasm locals for the whole call. The region dispatches between its blocks until the peripheral budget passed by the fast loop runs out or control leaves it.

Each block checks its own P words the first time it runs in a call, then the remaining budget. Close to the budget it runs only the instructions that still fit, so the fast loop never steps toward a peripheral deadline one instruction at a time. The region entry checks the mode bits it cannot model, the scale-up bit it was compiled for and the addressing mode of every address register it uses. A modulo register's M, mask and modulus load at entry. A failed entry check returns −1 and the fast loop recompiles that PC, up to eight times. Every block start of a region shares its reference-counted table slot. Loop setup, `REP`, interrupts, peripheral accesses and all forms without a lowering stay in the upstream interpreter.

The firmware rewrites a few instructions while it runs: a `jses` that alternates with `nop`, the targets of two `jmp` instructions and the operand of an immediate move. The compiler records the words each compile reads. When a later compile reads another version at the same address, that instruction starts its own block, one per version seen, and the dispatch takes the block whose words match P memory. Regions compiled before the patch are retired through a per-region byte that their entry check reads. A block whose words changed before anything ran returns −2, and the fast loop recompiles that PC at once. A block whose words changed later, after other blocks ran, exits normally, and the fast loop reaches the same −2 when it calls the region at that PC.

A live render worker paces the region compiler: compiling may take at most a quarter of wall time beyond an 8 ms burst, and a deferred request is retried 32 passes later. VERIFIED: The first note of the Virus score made about 1,450 regions hot within half a second, about 105 ms of compiling. With a 64-run threshold and no pacing, an eight-module live rack (four Virus B, four JL8000) underran in three of six runs on a loaded host. With pacing it had none in four, while offline rendering, which compiles at once, kept its speed. A 1,024-run threshold also avoided the underruns but rendered the Virus score 5 to 9% slower offline.

The upstream polling-loop check (`poll-loop.inc`) skips whole iterations of a loop whose registers and memory repeat, up to the next peripheral deadline. Regions run while it is armed. They flag any memory or stack write that changed a value, and the check skips only after an iteration without one. At a backward short `Bcc` a region stores the registers it writes and calls the check itself (`DSP::wasmBackedge`), so a polling loop stays in Wasm. Skipping whole periods short of the deadline leaves the same state there as running them, so the check decides the speed, not the result.

VERIFIED: On the Virus score, regions executed about 183 million guest instructions and the polling check skipped 511 million idle iterations. The render took 810 ms against 3,068 ms for the first-release engine, best of eight interleaved rounds, bit-exact against the native digest. VERIFIED: In the same rounds the previous region compiler took 1,227 ms. Running regions while the polling check is armed made it 1.15 times faster. Partial blocks at the deadline brought that to 1.35 times. Recompiling at once on changed code, the back-edge call, word checks once per call and in pairs, one bounds compare per access, a self-modification check only after writes that can reach code, and the 64-run threshold brought it to 1.51 times. VERIFIED: These alternatives were measured and dropped. Tail calls through a PC-indexed table for every exit were 2% slower than direct links. Compiling called subroutines into each caller was 2.5% slower. Compiling short linked blocks again was 5% slower with 38% more code. One local per CCR flag and merged flag updates made no difference. VERIFIED: Earlier, one Wasm function per basic block rendered in 1,950 ms: per-call register loads and stores and the fast-loop round trip dominated short blocks. Guarding the modulus by value instead of by mode made loops that switch M between calls recompile until they were left to the interpreter.

On both boards the JIT runs during actual firmware rendering. Device and compiler startup happen off the live audio thread.

A rack is several `VaSynth` instances on one AudioContext. Each instance owns a dedicated Worker with its own engine heap, so the browser runs their render loops on separate threads. Their worklet nodes only copy from their rings on the audio thread. VERIFIED: An eight-module demo rack (four JL8000, four Virus B) held a note with zero underruns, at 2.36 to 2.79 cores of summed render time per wall second. VERIFIED: Emscripten pthreads inside one engine made both cores 1% slower. Neither board offers parallel work at that grain: the Virus has one sequential DSP. The JP's four ESP frames per sample cost about 1.6 microseconds for the whole board, which a cross-thread barrier per sample would exceed.

`mode: 'jit'` is the default. `mode: 'interpreter'` supplies a comparison path. `mode: 'desktop-jit'` on JL8000 reproduces the desktop optimizer's delayed activation of uploaded microcode and its uncompressed external-RAM writes. Desktop mode reports an error for guest programs with unsupported delayed jumps. Cycle mode keeps an interpreter fallback for those programs. A SHA-256 check binds model to revision before any flash bytes enter the emulator. Each instance allocates its own heap and state. The browser's Wasm runtime isolates each instance. Additional device revisions require a corresponding local firmware test.

## Demo layers, programs and envelopes

The demo reads program names and amp envelopes from the loaded flash image itself. It does not ship a preset list, so a name can never belong to a different image. VERIFIED: gearmulator's ROM readers locate the JL8000 patch table by its first name in 0xa0-byte records and the Virus B bank A singles at 0x50000 in 256-byte records. VERIFIED: offline renders of program changes 0, 3, 51, 72 and 82 on the JL8000 and 0, 1 and 126 on the Virus B matched those tables' attack, release and octave values. Program change N therefore names table entry N.

An envelope edit goes to the program being played. The JL8000 gets an original vendor DT1 SysEx to the temporary performance's upper patch (01 00 40 36 to 39); the Virus B gets CC 59, 60, 61 and 63. VERIFIED: both paths changed the rendered attack, decay and release. The view's seconds come from renders, not from a manual. Each render was divided by an attack-0, sustain-127 render of the same program, so the program's own level modulation cancels. VERIFIED: from value 64 up, every 8 values multiply a stage's time by 1.3 to 1.6, except the Virus B attack, which doubles. The decay and release renders stopped at 21 seconds, so the view extends them above value 112 at the measured growth rate. The sustain level shows the parameter's share of 127, and the view draws no Virus sustain slope.

Split is the default mode and opens one module per layer. The mode and the rack size decide which modules exist and how the master gain is divided, so changing one while audio runs closes the modules and opens the new set. Changing them in place would mean rebuilding the same modules, gains and layer routing piece by piece. A note-off goes to the layer its note-on went to, so moving the split point never strands a note. A MIDI input message is filtered by channel and then moved to channel 1, the channel both instruments receive on. Program changes from the input follow the single-mode program; split layers keep their own programs. Both layers play the selected instrument. Each test phrase names a bass and a lead program per instrument, and choosing a phrase, an instrument or a mode loads them. Split also sets the layer levels so both parts have the same RMS. VERIFIED: an offline audition, one held note 1.5 seconds after the program change, put every chosen bass an octave below its key, as the parts are written, and every lead within 40 ms of half its level. The split's lead layer plays the pad chords under the melody, so a lead must be polyphonic. VERIFIED: the JL8000's Sup-Jup Lead has its mono switch on and cut a held note by 33.8 dB when a second note started, so Polar Signal uses Waspy Synth; every chosen JL8000 lead has the switch off.

The first Virus B choices matched names only and sounded wrong. VERIFIED: an audition of all 128 programs showed why: Goa4 It retriggered with a release tail level with the note, Voyager and Mallet swept their pitch by about two octaves while held, and Cold Saw and KyotoLd rang on 4 to 6 dB below the note after its release. The Virus B programs now come from those that hold their pitch within 40 cents, do not retrigger and fall at least 6 dB within 0.3 seconds of the release. Each lead also had to keep a held note's fundamental within 2 dB of its own decay when a second note joined. VERIFIED: single byte 94 is 0 on every chosen lead. It was nonzero on every program the note test found mono, except two whose test was unreliable. Mountain King uses the user's choice, Bassic JS under Prodigy JS. From those, every other phrase takes the program closest to its JL8000 choice in spectral centroid per fundamental, decay and stereo width. Many clean Virus B programs sound an octave below their key. A preset therefore carries an octave shift that the phrase playback and the export apply, while keys played live sound where the program puts them. VERIFIED: offline renders of each phrase's parts at velocity 96 measured the RMS values the levels use. Each part renders in a freshly booted engine, because parts rendered back to back measured up to 1.3 dB apart from the same programs. Both modes keep the master gain's division by the square root of the module count.

In the demo, the JL8000 and the Virus B boot their bundled free firmware until the user loads an image (`firmware/README.md`). A free image holds its own presets at the program numbers, so a phrase names a second preset set per instrument for it (`jp8000-free`, `virus-b-free` in `demo/score.ts`), chosen and measured as above; the original vendor's numbers would select unrelated sounds there. VERIFIED: the free Vaccine B image's bank A holds no LD lead with key mode 0 other than LD SawUni and LD Stab, and its PL plucks sit in bank B, which a program change alone does not reach, so its leads are those two and PD pads with a short release.

The phrases quote no copyrighted song, because the repository publishes them. Night Transit, Polar Signal and Midnight Ferry are written for the demo. Ode to Joy and In the Hall of the Mountain King are public-domain melodies in arrangements written here.

VERIFIED: one second after a program change, the JL8000 answered a note 96 ms late, while from 1.37 seconds on it answered within 4 ms. The Virus B answered within 8.4 ms. The export worker therefore renders 1.5 seconds after the program change and drops them, so every layer starts on the beat.

## Instrument facade

`src/instrument.ts` puts the four models behind the processor shape of defuss-audio-processors (`spec`, `render`, `live`). The README's "Use as producers in defuss-audio-processors" section describes the use. Each parameter is MIDI that the device already takes. This avoids a second control path into the engines, and the device's own qualification covers it.

- JL8000: a DT1 writes the patch byte to the upper and the lower patch, as the panel does with both parts selected. Why not the panel's pots: a pot reaches the byte through the firmware's knob curve. VERIFIED: in an offline probe, a pot set to the place of value 105 stored 112. The names, ranges and value names come from Gearmulator's je8086 parameter descriptions, from the pinned 2.2.2 archive. The defaults are the bundled free image's power-on values, read back by RQ1 in `tests/instrument.test.ts`.
- Vaccine B: a parameter change goes to the edit buffer. VERIFIED: in offline probes, a note at frame 0 was lost and one at 0.1 s sounded. A change sent before the first edit-buffer request changed the sound but never showed in a read. Changes after the request did, even in the same block. So the facade boots 0.25 s and sends a request at open before it sets anything. The JL8000 keeps its 2 s boot.
- LS-101 and LA-303: open applies every default, so `default` is the value they start with. The LA-303's defaults are the circuit's power-on knobs, rounded to whole steps.
- Offline, events are queued one 128-frame block ahead. A long automation then never fills the 8,192-event queue, and on one frame the parameters come before the MIDI. Live, a `performance.now()` time becomes a context time through `getOutputTimestamp()`, which is how that package maps the times of its MIDI cables.

## Time and buffers

A stable bounded MIDI heap holds up to 8,192 events and 1 MiB of packet data. Validation precedes insertion. Event boundaries split the renderer before the affected interval. Immediate events reach the first unrendered frame. Already queued PCM sets a lower bound on live control latency. The worker tracks output frames separately from device-rate frames and records late deliveries. Seconds-based submissions round once to the output sample grid. A live producer underrun shifts the audible time of previously queued musical events. New absolute-time submissions use the most recent audio-thread clock mapping.

The converter carries integer phase and 96 input samples of history across calls. It uses 512 fractional phases and a Blackman window. Its filter delay is 47.5 input samples. At equal rates it copies stereo directly and the delay is zero. The convolution is unrolled 16 times with one accumulator per channel in tap order. Separate partial sums would be faster but would change the rounding, and the output stays byte-identical to the plain loop. Ring writes publish complete stereo pairs. The consumer reads the actual render quantum, fills missing frames with zero and counts them. The worklet never waits on the worker. A producer can wait for consumer capacity. Live PCM uses SharedArrayBuffer. The emulator's private Wasm memory belongs to its worker.

## MIDI out and the JL8000 panel

Each engine call returns the instrument's MIDI out as whole messages. The device keeps them in a queue capped at 1 MiB, dropping the oldest and counting the dropped bytes in `stats()`. The live worker drains the queue after every block and posts it to the page (`VaSynth.onmidiout`); offline code calls `takeMidiOut()`. The page side keeps what arrives before a listener is set, such as a preroll's boot messages while `open()` is pending, up to the newest 1 MiB. VERIFIED: with a 4 s preroll the site's display stayed blank until this buffer existed (`docs/jl8000/browser_check.py`). A page that never drains it loses only old messages, so a long offline render cannot run out of memory.

The JL8000 board reports its display and LEDs this way and takes panel input as SysEx with manufacturer ID 0x7D, the emulator's remote control. Upstream sends the display memory and takes button presses. This tree adds two hooks in `jeLib`: the LED latch bytes go out whenever the firmware changes one, and a pot value goes into the A/D converter the firmware scans. A page can then drive the firmware's own panel instead of reimplementing its menus and modes, which is how `docs/jl8000` works. VERIFIED: `tests/panel.test.ts` drives both hooks through the public offline API. VERIFIED: with the hooks built in, all six release records requalified bit-exact (2026-12-07); the hooks change no audio unless a pot is moved.

## Hosting and privacy

Live playback needs a secure context, AudioWorklet and cross-origin isolation. Serve `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. The local server serves only the demo, the distribution and the JL8000 site (`docs/`) under a CSP allowing same-origin scripts and Wasm compilation. Deploy the ESM loaders, worker, worklet and binary assets at their original relative URLs. Each engine has a static loader. The application reads firmware with the local File API. The server has no upload route. Firmware bytes and board state live in memory. Web MIDI access is requested only when audio starts. Incoming messages stay in the page, and SysEx access is never requested. The JL8000 site keeps an image you load in the browser's IndexedDB, and its presets and preferences in `localStorage`; none of them leaves the browser.

The engines build from `vendor/gearmulator`, a trimmed copy of the pinned `μcor`/Gearmulator 2.2.2 source with this project's changes applied in place. `scripts/vendor-diff.py` prints those changes against the pristine archive, which the native oracle builds unchanged. VERIFIED: A fresh build directory reproduces all four engine files byte for byte (`evidence/clean-engine-build.json`).

The native reference tools run on Linux x86-64. They write PCM and, for the JP board, initialized battery RAM in a private working directory. Release archives contain source code, rebuilt engine images, numerical receipts and the bundled free firmware images. The two user-supplied original flash images remain external.
