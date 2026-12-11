/**
 * The LA-303 as a Device: one WebAssembly instance holds the uCOM-43 controller, its battery RAM and the circuit voice
 * (native/la303/engine). Why the shared Device interface rather than an LA-303 API of its own: the live worker, the
 * offline Session, scheduling and MIDI-out handling stay one code path for every model, as for the LS-101. Panel,
 * pattern, memory and real-time clock messages travel as SysEx (protocol.ts) because the transport carries channel
 * messages and SysEx only. VERIFIED: tests/la303/device.test.ts drives both factories, memory writes and MIDI clock.
 */
import type { Device } from '../device.ts';
import {
  LA303_OP, LA303_RAM_NIBBLES, la303MemoryReply, la303Op, la303StatusReply, validLa303Ram,
  type La303Status,
} from './protocol.ts';

interface Board {
  memory: WebAssembly.Memory;
  _initialize?(): void;
  la_init(rate: number): number;
  la_render(frames: number): number;
  la_control(index: number, value: number): void;
  la_tempo(bpm: number): void;
  la_mode(position: number): void;
  la_track(track: number): void;
  la_key(key: number, down: number): void;
  la_run(down: number): void;
  la_clock(level: number): void;
  la_sync(external: number): void;
  la_midi(status: number, a: number, b: number): void;
  la_panic(): void;
  la_ram(): number;
  la_set_ram(ptr: number, count: number): number;
  la_state(index: number): number;
  la_rom_buffer(): number;
  la_load_rom(): number;
}

function status(board: Board): La303Status {
  return {
    running: !!board.la_state(0), dac: board.la_state(1), gate: !!board.la_state(2),
    accent: !!board.la_state(3), slide: !!board.la_state(4), leds: board.la_state(5),
    mode: board.la_state(6), track: board.la_state(7),
  };
}
function battery(board: Board): Uint8Array {
  const pointer = board.la_ram();
  return new Uint8Array(board.memory.buffer, pointer, LA303_RAM_NIBBLES);
}

function applyPattern(board: Board, bytes: Uint8Array) {
  const group = bytes[5]!, section = bytes[6]!, pattern = bytes[7]!;
  if (bytes.length !== 41 || group >= 4 || section >= 2 || pattern >= 8) return;
  const rows = bytes.subarray(8, 40);
  if (rows.some(n => n > 15)) return;
  // Three battery-backed 1K x 4 memories. Only the addressed note and modifier rows change.
  const addr = 0x400 + 0x200 * group + 0x100 * section + 16 * pattern;
  const image = battery(board);
  image.set(rows.subarray(0, 16), addr);
  image.set(rows.subarray(16), addr + 0x80);
  board.la_set_ram(image.byteOffset, image.length);
}

/** Live and offline sessions own separate WASM instances. A supplied 2 KiB program runs on the same board. */
export async function openLa303Device(rate: number, assets: URL, firmware?: Uint8Array): Promise<Device> {
  if (!Number.isSafeInteger(rate) || rate < 8000 || rate > 192000) throw new RangeError('Unsupported LA-303 sample rate');
  if (firmware !== undefined && (!(firmware instanceof Uint8Array) || firmware.length !== 2048))
    throw new RangeError('LA-303 controller images must contain exactly 2048 bytes');
  const url = new URL('la303_engine.wasm', assets);
  const bytes = url.protocol === 'file:' && typeof process !== 'undefined' && process.versions.node
    ? await (await import('node:fs/promises')).readFile(url)
    : await fetch(url).then(response => {
      if (!response.ok) throw new Error(`Could not load LA-303 engine (${response.status})`);
      return response.arrayBuffer();
    });
  const wasm = await WebAssembly.instantiate(new Uint8Array(bytes), {});
  let board: Board | undefined = wasm.instance.exports as unknown as Board;
  board._initialize?.();
  if (!board.la_init(rate)) throw new Error('LA-303 board initialization failed');
  if (firmware) {
    const ptr = board.la_rom_buffer();
    new Uint8Array(board.memory.buffer, ptr, 2048).set(firmware);
    if (!board.la_load_rom()) throw new Error('LA-303 controller rejected the image');
  }
  let pcm: Float32Array | undefined;
  let frames = 0;
  let dropped = 0, queued = 0;
  const replies: Uint8Array[] = [];
  function enqueue(p: Uint8Array) {
    if (queued + p.length > 1024 * 1024) { dropped += p.length; return; }
    replies.push(p);
    queued += p.length;
  }
  function live(): Board {
    if (!board) throw new Error('LA-303 device is closed');
    return board;
  }
  return {
    render(left, right, offset, count) {
      const c = live();
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(count) || count < 0 || offset < 0 || offset + count > Math.min(left.length, right.length))
        throw new RangeError('Invalid stereo render range');
      for (let at = 0; at < count; at += 128) {
        const n = Math.min(128, count - at);
        const ptr = c.la_render(n);
        if (!pcm || pcm.buffer !== c.memory.buffer || pcm.byteOffset !== ptr) pcm = new Float32Array(c.memory.buffer, ptr, 128);
        const block = n === 128 ? pcm : pcm.subarray(0, n);
        left.set(block, offset + at);
        right.set(block, offset + at);
      }
      frames += count;
    },
    midi(bytes) {
      const c = live();
      if (bytes[0] !== 0xf0) { c.la_midi(bytes[0]!, bytes[1] ?? 0, bytes[2] ?? 0); return; }
      const op = la303Op(bytes);
      if (op === LA303_OP.pattern) { applyPattern(c, bytes); return; }
      if (op === LA303_OP.memory) {
        const data = bytes.subarray(5, -1);
        if (validLa303Ram(data)) {
          const image = battery(c);
          image.set(data);
          c.la_set_ram(image.byteOffset, image.length);
        }
        return;
      }
      if (bytes.length !== 8) return;
      const a = bytes[5]!, b = bytes[6]!, value = a | (b << 7);
      switch (op) {
        case LA303_OP.control: if (a < 8 && (a !== 7 || b <= 1)) c.la_control(a, b); break;
        case LA303_OP.key: if (a <= 22 && b <= 1) c.la_key(a, b); break;
        case LA303_OP.tempo: if (value >= 40 && value <= 300) c.la_tempo(value); break;
        case LA303_OP.mode: if (value <= 3) c.la_mode(value); break;
        case LA303_OP.track: if (value <= 6) c.la_track(value); break;
        case LA303_OP.run: if (value <= 1) c.la_run(value); break;
        case LA303_OP.sync: if (value <= 1) c.la_sync(value); break;
        case LA303_OP.clock: if (value <= 1) c.la_clock(value); break;
        case LA303_OP.panic: if (value === 0) c.la_panic(); break;
        case LA303_OP.realtime: if ([8, 10, 11, 12].includes(a) && b === 0) c.la_midi(0xf0 | a, 0, 0); break;
        case LA303_OP.status: if (value === 0) enqueue(la303StatusReply(status(c))); break;
        case LA303_OP.readMemory: if (value === 0) enqueue(la303MemoryReply(battery(c))); break;
      }
    },
    takeMidiOut() {
      live();
      const out = new Uint8Array(queued);
      let offset = 0;
      for (const p of replies) { out.set(p, offset); offset += p.length; }
      queued = 0;
      replies.length = 0;
      return out;
    },
    stats() {
      const c = live();
      return { nativeRate: rate, outputRate: rate, nativeFrames: frames, midiOutDroppedBytes: dropped,
        running: c.la_state(0), dac: c.la_state(1), gate: c.la_state(2), accent: c.la_state(3),
        slide: c.la_state(4), leds: c.la_state(5), mode: c.la_state(6), track: c.la_state(7),
        note: c.la_state(8), strobes: c.la_state(9), boardGate: c.la_state(10),
        boardAccent: c.la_state(11), boardSlide: c.la_state(12) };
    },
    close() { board = undefined; pcm = undefined; replies.length = 0; queued = 0; },
  };
}
