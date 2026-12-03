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

The JP-8000 runs its H8 board and four ESP chips. The compiler (`src/jit/esp.ts`) turns each chip's two 384-step programs into one Wasm function per sample frame. Generated functions read the board's own memory. The accumulators and their three-step pipeline stay in Wasm locals. A value is reduced to 30 bits only where something reads it, because that reduction commutes with 32-bit addition. An IRAM entry that the frame has already stored or loaded is reused from a local instead of loaded again. Unsupported control flow runs through the chip interpreter.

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

A live render worker paces the region compiler: compiling may take at most a quarter of wall time beyond an 8 ms burst, and a deferred request is retried 32 passes later. VERIFIED: The first note of the Virus score made about 1,450 regions hot within half a second, about 105 ms of compiling. With a 64-run threshold and no pacing, an eight-module live rack (four Virus B, four JP-8000) underran in three of six runs on a loaded host. With pacing it had none in four, while offline rendering, which compiles at once, kept its speed. A 1,024-run threshold also avoided the underruns but rendered the Virus score 5 to 9% slower offline.

The upstream polling-loop check (`poll-loop.inc`) skips whole iterations of a loop whose registers and memory repeat, up to the next peripheral deadline. Regions run while it is armed. They flag any memory or stack write that changed a value, and the check skips only after an iteration without one. At a backward short `Bcc` a region stores the registers it writes and calls the check itself (`DSP::wasmBackedge`), so a polling loop stays in Wasm. Skipping whole periods short of the deadline leaves the same state there as running them, so the check decides the speed, not the result.

VERIFIED: On the Virus score, regions executed about 183 million guest instructions and the polling check skipped 511 million idle iterations. The render took 810 ms against 3,068 ms for the first-release engine, best of eight interleaved rounds, bit-exact against the native digest. VERIFIED: In the same rounds the previous region compiler took 1,227 ms. Running regions while the polling check is armed made it 1.15 times faster. Partial blocks at the deadline brought that to 1.35 times. Recompiling at once on changed code, the back-edge call, word checks once per call and in pairs, one bounds compare per access, a self-modification check only after writes that can reach code, and the 64-run threshold brought it to 1.51 times. VERIFIED: These alternatives were measured and dropped. Tail calls through a PC-indexed table for every exit were 2% slower than direct links. Compiling called subroutines into each caller was 2.5% slower. Compiling short linked blocks again was 5% slower with 38% more code. One local per CCR flag and merged flag updates made no difference. VERIFIED: Earlier, one Wasm function per basic block rendered in 1,950 ms: per-call register loads and stores and the fast-loop round trip dominated short blocks. Guarding the modulus by value instead of by mode made loops that switch M between calls recompile until they were left to the interpreter.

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
