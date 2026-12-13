import { createEspJit } from './jit/esp.ts';
import { createDspJit } from './jit/dsp563.ts';
import { RateConverter } from './rate.ts';

export type Model = 'jp8000' | 'virus-b' | 'nord2x';
export type Execution = 'jit' | 'interpreter' | 'desktop-jit';
export interface Device {
  render(left: Float32Array, right: Float32Array, offset: number, count: number): void;
  midi(packet: Uint8Array): void;
  /** The MIDI the instrument sent since the last call, as whole messages in order; empty when there is none. */
  takeMidiOut(): Uint8Array;
  stats(): Record<string, number>;
  close(): void;
}
interface Module {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(bytes: number): number; _free(ptr: number): void;
  _gmr_create(model: number, rate: number): number; _gmr_load_rom(handle: number, ptr: number, size: number): number;
  _gmr_is_valid(handle: number): number; _gmr_get_samplerate(handle: number): number; _gmr_destroy(handle: number): void;
  _gmr_process(handle: number, input: number, output: number, count: number, midi: number, size: number, midiOut: number, cap: number, sizeOut: number): number;
  _va_virus_jit_mode?(mode: number): void; _va_virus_jit_stat?(index:number): number;
}
const devices = {
  jp8000: {id: 4, name: 'je8086', hash: 'd2c7f2ccf457553c5c05b2095a187f700e481c67a4bbde1ef793f5241f7d3061'},
  'virus-b': {id: 0, name: 'osirus', hash: '7cced72a1465feca71163117934082386da5799eedd48150be2fa6e00962242f'}
};
async function readWasm(url: URL): Promise<Uint8Array> {
  if (url.protocol === 'file:' && typeof process !== 'undefined' && process.versions.node) {
    const fs = await import('node:fs/promises');
    return fs.readFile(url);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load engine (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}
/** The free/libre JL8000 firmware that firmware/jp8000-free.bin ships: built from jl8000-firmware-oss
 *  (GPL-3.0-or-later; firmware/README.md names the source revision). */
export const FREE_JP8000_SHA256 = 'b24e3e3c7e38c814ce9a2114e2f5564233fe838e6963791b5a8b9697ad3b7a26';
/** The free/libre Virus B firmware that firmware/vaccine-b-free.bin ships: built from vaccine-b-firmware-oss
 *  (GPL-3.0-or-later; firmware/README.md names the source revision). */
export const FREE_VIRUS_B_SHA256 = '39c3c847c58dcc02719bfb8589de782d6f9b183eb1705ee6d80c960896013e0a';
/** The flash images this release boots without allowUnverifiedFirmware, by SHA-256: each instrument's supported
 *  original release and its free firmware. Why exact hashes rather than a format check: the board emulator
 *  runs whatever code an image holds, so only images whose behaviour the tests have rendered are listed
 *  (tests/firmware.test.ts). */
export const FIRMWARE: Record<string, {model: 'jp8000' | 'virus-b'; variant: string}> = {
  [devices.jp8000.hash]: {model: 'jp8000', variant: 'Original vendor JL8000 v1.05'},
  [devices['virus-b'].hash]: {model: 'virus-b', variant: 'Access Virus B'},
  [FREE_JP8000_SHA256]: {model: 'jp8000', variant: 'OSS JL8000 free'},
  [FREE_VIRUS_B_SHA256]: {model: 'virus-b', variant: 'OSS Vaccine B free'},
};
/** The SHA-256 of a 512 KiB image and, when FIRMWARE lists it, its instrument and release; an unlisted image, such
 *  as a rebuilt firmware, gets neither and boots only with allowUnverifiedFirmware. */
export async function describeFirmware(bytes: Uint8Array): Promise<{sha256: string; model?: 'jp8000' | 'virus-b'; variant?: string}> {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== 524288) throw new Error('Expected a 512 KiB JL8000 or Virus B flash image');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
  const sha256 = Array.from(hash, n => n.toString(16).padStart(2, '0')).join('');
  return {...FIRMWARE[sha256], sha256};
}
/** Local-only identity check before giving a full ROM to the board emulator. */
export async function identifyFirmware(bytes: Uint8Array): Promise<'jp8000' | 'virus-b'> {
  const {model, sha256} = await describeFirmware(bytes);
  if (!model) throw new Error(`Unrecognized firmware revision (${sha256.slice(0,12)}). See the supported firmware table.`);
  return model;
}
/** `realtime` paces the Virus region compiler for a live render loop (createDspJit). `allowUnverified` boots a
 *  512 KiB image no supported revision matches, such as a rebuilt firmware, as `model`; a supported revision must
 *  still be `model`'s. A hash allow-list cannot serve a firmware that changes with every build.
 *  VERIFIED: the jl8000-firmware-oss image c01ec4bb rendered in jit, interpreter and desktop-jit through this path,
 *  its jit PCM identical to its interpreter PCM. */
export async function openDevice(model: Model, firmware: Uint8Array, outputRate: number, assets: URL, mode: Execution = 'jit', realtime = false, allowUnverified = false): Promise<Device> {
  if (model === 'nord2x') throw new Error('Nord Lead 2X has no qualified JIT backend in this release');
  if (mode !== 'jit' && mode !== 'interpreter' && !(model==='jp8000' && mode==='desktop-jit')) throw new RangeError('Unsupported execution mode');
  if (!Number.isSafeInteger(outputRate) || outputRate < 8000 || outputRate > 192000) throw new RangeError('Unsupported output rate');
  // Capture before the first await so an in-flight call cannot swap in different bytes after validation.
  const owned = new Uint8Array(firmware);
  const known = await describeFirmware(owned);
  if (!known.model && !allowUnverified) throw new Error(`Unrecognized firmware revision (${known.sha256.slice(0,12)}). See the supported firmware table, or set allowUnverifiedFirmware for a rebuilt image.`);
  if (known.model && known.model !== model) throw new Error('Firmware belongs to a different instrument');
  const def = devices[model];
  const [factory, wasmBinary] = await Promise.all([
    import(new URL(`${def.name}_engine.mjs`, assets).href), readWasm(new URL(`${def.name}_engine.wasm`, assets))
  ]);
  const esp = model === 'jp8000' && mode !== 'interpreter' ? createEspJit(mode==='desktop-jit'?'desktop':'cycle') : undefined;
  const dsp = model === 'virus-b' && mode === 'jit' ? createDspJit({ realtime }) : undefined;
  // printErr: the JL8000 engine logs every display command there (hardwareLib/lcd.cpp); failures still throw.
  const mod: Module = await factory.default({ wasmBinary, noInitialRun: true, print(){}, printErr(){}, ...esp?.options, ...dsp?.options });
  if (model === 'virus-b') {
    if (mode === 'jit' && !mod._va_virus_jit_mode) throw new Error('Virus engine lacks its JIT entry point');
    mod._va_virus_jit_mode?.(mode === 'jit' ? 1 : 0);
  }
  const handle = mod._gmr_create(def.id, outputRate);
  if (!handle) throw new Error('Device allocation failed');
  const pointers: number[] = [];
  function alloc(size: number) { const ptr = mod._malloc(size); if (!ptr) throw new Error('Wasm allocation failed'); pointers.push(ptr); return ptr; }
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    for (const ptr of pointers) mod._free(ptr);
    mod._gmr_destroy(handle);
  }
  try {
    const rom = alloc(owned.length);
    mod.HEAPU8.set(owned, rom);
    const code = mod._gmr_load_rom(handle, rom, owned.length);
    mod._free(rom); pointers.pop();
    if (code !== 0 || !mod._gmr_is_valid(handle)) throw new Error(`Device boot failed (${code})`);
    const nativeRate = mod._gmr_get_samplerate(handle);
    const rate = new RateConverter(nativeRate, outputRate);
    const midiCapacity = 1024 * 1024;
    const midiAt = alloc(midiCapacity), pcmAt = alloc(2048 * 2 * 4);
    // MIDI out: the engine writes whole messages per call; a page that never drains them keeps the newest 1 MiB.
    // VERIFIED: tests/panel.test.ts reads the JL8000's LCD and LED messages from here.
    const outCapacity = 64 * 1024, outAt = alloc(outCapacity), outSizeAt = alloc(4);
    const outChunks: Uint8Array[] = [];
    let outBytes = 0, outDropped = 0;
    let pending = 0, nativeFrames = 0, outView: Float32Array | undefined;
    function pull(count:number) {
      const code = mod._gmr_process(handle, 0, pcmAt, count, midiAt, pending, outAt, outCapacity, outSizeAt);
      if (code !== 0) throw new Error(`Device render failed (${code})`);
      const sent = new DataView(mod.HEAPU8.buffer).getUint32(outSizeAt, true);
      if (sent) {
        outChunks.push(mod.HEAPU8.slice(outAt, outAt + sent)); outBytes += sent;
        while (outBytes > 1024 * 1024) { const old = outChunks.shift()!; outBytes -= old.length; outDropped += old.length; }
      }
      pending = 0; nativeFrames += count;
      if (!outView || outView.buffer !== mod.HEAPF32.buffer) outView = new Float32Array(mod.HEAPF32.buffer, pcmAt, 4096);
      return outView;
    }
    return {
      midi(packet) {
        if (closed) throw new Error('Device closed');
        if (packet.byteLength > midiCapacity - pending) throw new RangeError('Native MIDI queue full');
        mod.HEAPU8.set(packet, midiAt + pending); pending += packet.byteLength;
      },
      takeMidiOut() {
        if (outChunks.length === 1) { outBytes = 0; return outChunks.pop()!; }
        const bytes = new Uint8Array(outBytes);
        let at = 0;
        for (const chunk of outChunks) { bytes.set(chunk, at); at += chunk.length; }
        outChunks.length = 0; outBytes = 0;
        return bytes;
      },
      render(left, right, offset, count) {
        if (closed) throw new Error('Device closed');
        if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(count) || offset<0 || count<0 || offset+count > Math.min(left.length,right.length)) throw new RangeError('Invalid stereo render range');
        rate.render(left, right, offset, count, pull);
      },
      stats() {
        const e = esp?.stats;
        return { nativeRate, nativeFrames, outputRate, midiOutDroppedBytes: outDropped, srcDelaySeconds:rate.groupDelaySeconds, desktopTiming:mode==='desktop-jit'?1:0, jitEnabled: mode==='interpreter'?0:1,
          jitCacheHits:e?.cacheHits ?? 0, jitModules: e?.compiled ?? mod._va_virus_jit_stat?.(0) ?? 0, jitCompiledFrames:e?.compiledFrames ?? 0,
          jitFallbackFrames:e?.interpretedFrames ?? 0, jitCompiledInstructions:mod._va_virus_jit_stat?.(1) ?? 0,
          jitMultiplyInstructions:mod._va_virus_jit_stat?.(4) ?? 0, jitIdleInstructions:mod._va_virus_jit_stat?.(3) ?? 0, jitInterpreterInstructions:mod._va_virus_jit_stat?.(2) ?? 0, jitUnsupported:e?.unsupported ?? 0, jitBytes:e?.generatedBytes ?? mod._va_virus_jit_stat?.(5) ?? 0, jitCompileMs:e?.compileMs ?? mod._va_virus_jit_stat?.(6) ?? 0,
          // VERIFIED: jitRegion* count the DSP56300 region compiler (src/jit/dsp563.ts); the counters above keep the per-instruction translator's.
          jitRegions:dsp?.stats.compiled ?? 0, jitRegionInstructions:mod._va_virus_jit_stat?.(8) ?? 0, jitRegionBytes:dsp?.stats.generatedBytes ?? 0, jitRegionCompileMs:dsp?.stats.compileMs ?? 0 };
      }, close
    };
  } catch (error) { close(); throw error; }
}
