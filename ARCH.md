# Architecture

The browser allocates a dedicated worker per instrument. The worker owns the Emscripten instance, DSP state, MIDI heap, compiler and sample-rate converter. The AudioWorklet owns the consumer cursor of a fixed-capacity ringbuf.js PCM queue. Offline rendering calls the same session and resampler directly.

```mermaid
flowchart TD
  U["UI or DAW"] -->|MIDI| W["Render worker"]
  W --> J["Guest DSP JIT"]
  J --> P["Native-rate device PCM"]
  P --> S["Streaming sinc converter"]
  S --> R["Shared stereo FIFO"]
  R --> A["AudioWorklet"]
  A --> O["AudioContext"]
```

## Execution

The JP-8000 runs its H8 board and four ESP chips. The compiler specializes guest arithmetic, memory and multiplier operations and emits Wasm bytecode. Generated functions read the board's own memory. Structural edits trigger invalidation and compatible segments can be reused. Unsupported control flow runs through the chip interpreter.

The external-RAM transaction state machine is scheduled at compile time. The compiler simulates its control state over two frames from the live state and emits code only for the cycles that start, accumulate, latch or commit a transaction. The data path stays in Wasm locals. Each 96-cycle segment checks its predicted entry state and otherwise runs a generic variant that calls the original C++ method on every cycle that can change ERAM state. The earlier design made that call from the generated code on most cycles. Each call spilled the live accumulator locals, and on the JP score these calls took about half of the render time. An inline per-cycle state machine was also measured and was slower than the calls. A 96-cycle segment rendered about 20% faster than 48 cycles and about 15% faster than one 384-cycle function. The board loop advances the ASICs only from the microcontroller cycle at which a DSP sample completes. The intermediate calls only carried a residual and cost two 64-bit divisions per H8 instruction.

The Virus B runs the Osirus board and DSP56300. A region compiler (`src/jit/dsp563.ts`) emits the interpreter's instruction semantics inline as Wasm. Once a PC has run 1,024 times, the C++ fast loop asks for a region there. A region is up to 24 basic blocks reachable from that PC through static jumps, `JSR`/`RTS` and DO-loop back edges. The data, address, stack and status registers stay in Wasm locals for the whole call. The region dispatches between its blocks until the peripheral budget passed by the fast loop runs out or control leaves it.

Each block first checks its own P words and the remaining budget. The region entry checks the mode bits it cannot model, the scale-up bit it was compiled for and the addressing mode of every address register it uses. A modulo register's M, mask and modulus load at entry. A failed entry check returns −1 and the fast loop recompiles that PC, up to eight times. Every block start of a region shares its reference-counted table slot. Loop setup, `REP`, interrupts, peripheral accesses and all forms without a lowering stay in the upstream interpreter. A guarded polling-loop shortcut still advances stable guest state up to a peripheral deadline.

VERIFIED: On the Virus score, regions executed 154 million guest instructions, and 512 million polling iterations were skipped. The render took 1,259 ms against 3,094 ms for the first-release engine, bit-exact against the native digest. VERIFIED: One Wasm function per basic block rendered in 1,950 ms. Its per-call register loads and stores, and the fast-loop round trip, dominated short blocks. Blocks that called the resolved interpreter handlers back to back were 22 to 24% slower than plain interpretation. Guarding the modulus by value instead of by mode made loops that switch M between calls recompile until they were left to the interpreter.

On both boards the JIT runs during actual firmware rendering. Device and compiler startup happen off the live audio thread.

A rack is several `VaSynth` instances on one AudioContext. Each instance owns a dedicated Worker with its own engine heap, so the browser runs their render loops on separate threads. Their worklet nodes only copy from their rings on the audio thread. VERIFIED: An eight-module demo rack (four JP-8000, four Virus B) held a note with zero underruns, at 2.36 to 2.79 cores of summed render time per wall second. VERIFIED: Emscripten pthreads inside one engine made both cores 1% slower. Neither board offers parallel work at that grain: the Virus has one sequential DSP. The JP's four ESP frames per sample cost about 1.6 microseconds for the whole board, which a cross-thread barrier per sample would exceed.

`mode: 'jit'` is the default. `mode: 'interpreter'` supplies a comparison path. `mode: 'desktop-jit'` on JP-8000 reproduces the desktop optimizer's delayed activation of uploaded microcode and its uncompressed external-RAM writes. Desktop mode reports an error for guest programs with unsupported delayed jumps. Cycle mode keeps an interpreter fallback for those programs. A SHA-256 check binds model to revision before any flash bytes enter the emulator. Each instance allocates its own heap and state. The browser's Wasm runtime isolates each instance. Additional device revisions require a corresponding local firmware test.

## Time and buffers

A stable bounded MIDI heap holds up to 8,192 events and 1 MiB of packet data. Validation precedes insertion. Event boundaries split the renderer before the affected interval. Immediate events reach the first unrendered frame. Already queued PCM sets a lower bound on live control latency. The worker tracks output frames separately from device-rate frames and records late deliveries. Seconds-based submissions round once to the output sample grid. A live producer underrun shifts the audible time of previously queued musical events. New absolute-time submissions use the most recent audio-thread clock mapping.

The converter carries integer phase and 96 input samples of history across calls. It uses 512 fractional phases and a Blackman window. Its filter delay is 47.5 input samples. At equal rates it copies stereo directly and the delay is zero. The convolution is unrolled 16 times with one accumulator per channel in tap order. Separate partial sums would be faster but would change the rounding, and the output stays byte-identical to the plain loop. Ring writes publish complete stereo pairs. The consumer reads the actual render quantum, fills missing frames with zero and counts them. The worklet never waits on the worker. A producer can wait for consumer capacity. Live PCM uses SharedArrayBuffer. The emulator's private Wasm memory belongs to its worker.

## Hosting and privacy

Live playback needs a secure context, AudioWorklet and cross-origin isolation. Serve `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. The local server serves only the demo and distribution under a CSP allowing same-origin scripts and Wasm compilation. Deploy the ESM loaders, worker, worklet and binary assets at their original relative URLs. Each engine has a static loader. The application reads firmware with the local File API. The server has no upload route. Firmware bytes and board state live in memory.

The engines build from `vendor/gearmulator`, a trimmed copy of the pinned `μcor`/Gearmulator 2.2.2 source with this project's changes applied in place. `scripts/vendor-diff.py` prints those changes against the pristine archive, which the native oracle builds unchanged. VERIFIED: A fresh build directory reproduces all four engine files byte for byte (`evidence/clean-engine-build.json`).

The native reference tools run on Linux x86-64. They write PCM and, for the JP board, initialized battery RAM in a private working directory. Release archives contain source code, rebuilt engine images and numerical receipts. The two user-supplied flash images remain external.
