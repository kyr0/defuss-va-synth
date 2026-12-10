/**
 * The LS-101 as a Device: one WebAssembly instance holds the voice, the 80C49 and its board (native/ls101), rendered in
 * 128-frame blocks; the controller runs inside render(). Why the same Device interface as the firmware models: the live
 * worker, the offline Session and their scheduling, preroll and MIDI-out handling stay one code path for every model.
 * Sequence import and readout go through the controller's RAM, the same steps its LOAD entry writes.
 */
import type { Device } from '../device.ts';
import {
  decodeLs101Pattern,
  isLs101Message,
  LS101_OP,
  ls101Pattern,
  encodeLs101Trace,
  encodeLs101Jacks,
  type Ls101Step,
} from './protocol.ts';
interface Core {
  memory: WebAssembly.Memory;
  ls_init(rate: number): void;
  ls_render(frames: number): number;
  ls_state(key: number): number;
  ls_midi(status: number, a: number, b: number): void;
  ls_command(op: number, a: number, b: number): void;
  ls_pattern_begin(): void;
  ls_pattern_add(note: number, tie: number): void;
  ls_step(index: number): number;
  ls_jacks(): number;
}
const names = [
  'gate',
  'note',
  'envelope',
  'pitch',
  'loading',
  'playing',
  'steps',
  'step',
  'arp',
  'hold',
  'keyTranspose',
  'clockSource',
  'clock',
  'triggers',
  'cvOutVolts',
  'gateOutVolts',
  'voiceGate',
  'lfoLamp',
  'panelHold',
  'writeStep',
  'externalGate',
  'cvConnected',
];
export async function openLs101Device(rate: number, assets: URL, preroll = 0): Promise<Device> {
  if (!Number.isSafeInteger(rate) || rate < 8000 || rate > 192000) throw new RangeError('Unsupported output rate');
  const url = new URL('ls101_engine.wasm', assets);
  let bytes: Uint8Array;
  if (url.protocol === 'file:' && typeof process !== 'undefined' && process.versions.node) {
    bytes = await (await import('node:fs/promises')).readFile(url);
  } else {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Could not load LS-101 engine (${r.status})`);
    bytes = new Uint8Array(await r.arrayBuffer());
  }
  const { instance } = await WebAssembly.instantiate(Uint8Array.from(bytes));
  const core = instance.exports as unknown as Core;
  core.ls_init(rate);
  const buffer = new Float32Array(core.memory.buffer, core.ls_render(0), 128);
  let frames = 0,
    closed = false,
    trace = false;
  const jacks = new Uint8Array(core.memory.buffer, core.ls_jacks(), 128);
  let monitor = false,
    previousJack = -1;
  const output: Uint8Array[] = [];
  let head = 0,
    pendingBytes = 0,
    droppedBytes = 0;
  let patternDue: number | undefined;
  function enqueue(packet: Uint8Array) {
    if (packet.length > 1024 * 1024) {
      droppedBytes += packet.length;
      return;
    }
    output.push(packet);
    pendingBytes += packet.length;
    while (pendingBytes > 1024 * 1024) {
      const length = output[head++].length;
      pendingBytes -= length;
      droppedBytes += length;
    }
    if (head >= 256 && head * 2 >= output.length) {
      output.splice(0, head);
      head = 0;
    }
  }
  function reportPattern() {
    const steps: Ls101Step[] = [];
    for (let i = 0; i < core.ls_state(6); i++) {
      const code = core.ls_step(i);
      steps.push({ note: code ? (code >> 1) - 13 : null, legato: !!(code & 1) });
    }
    enqueue(ls101Pattern(steps));
  }
  function check() {
    if (closed) throw new Error('Device closed');
  }
  return {
    render(left, right, offset, length) {
      check();
      if (
        !Number.isSafeInteger(offset) ||
        !Number.isSafeInteger(length) ||
        offset < 0 ||
        length < 0 ||
        offset + length > Math.min(left.length, right.length)
      )
        throw new RangeError('Invalid stereo render range');
      for (let i = 0; i < length; i += 128) {
        const n = Math.min(128, length - i);
        core.ls_render(n);
        if (monitor)
          for (let j = 0; j < n; j++) {
            const state = jacks[j];
            if (state !== previousJack) {
              enqueue(encodeLs101Jacks(frames - preroll + i + j, state));
              previousJack = state;
            }
          }
        const mono = n === 128 ? buffer : buffer.subarray(0, n);
        left.set(mono, offset + i);
        right.set(mono, offset + i);
      }
      frames += length;
      if (patternDue !== undefined && frames >= patternDue) {
        patternDue = undefined;
        reportPattern();
      }
    },
    midi(bytes) {
      check();
      const privateOp = isLs101Message(bytes) ? bytes[4] : 0;
      if (privateOp === LS101_OP.trace && bytes.length === 7) {
        trace = !!bytes[5];
        return;
      }
      if (privateOp === LS101_OP.monitorCV && bytes.length === 7) {
        monitor = !!bytes[5];
        previousJack = -1;
        core.ls_command(LS101_OP.monitorCV, Number(monitor), 0);
        return;
      }
      if (bytes[0] === 0xf0 && !privateOp) return;
      // VERIFIED: Session renders its priming interval before musical frame zero. Trace and CV use that musical epoch.
      if (trace && privateOp !== LS101_OP.readPattern) enqueue(encodeLs101Trace(frames - preroll, bytes));
      if (bytes[0] !== 0xf0) {
        core.ls_midi(bytes[0], bytes[1] ?? 0, bytes[2] ?? 0);
        return;
      }
      if (!isLs101Message(bytes)) return;
      const op = bytes[4];
      if (op === LS101_OP.pattern) {
        const steps = decodeLs101Pattern(bytes);
        // A malformed or out-of-range pattern is ignored like any malformed packet: midi() runs in the render path, where
        // a throw would end a live instrument's render loop. ls101Pattern() refuses such steps at the caller.
        if (!steps || steps.some((s) => s.note !== null && (s.note < 41 || s.note > 104))) return;
        core.ls_pattern_begin();
        for (const step of steps) core.ls_pattern_add(step.note ?? -128, Number(step.legato));
      } else if (op === LS101_OP.readPattern && bytes.length === 7) {
        // The controller writes a step at its next panel scan, so a report taken at once can miss a key pressed in the
        // same block. VERIFIED (probe 2026-12-10): read at once, LOAD + key 60 reported []; 25 ms later, [60].
        patternDue = frames + Math.ceil(rate * .025);
      } else if ((op === LS101_OP.cv && bytes.length === 8) || (op !== LS101_OP.cv && bytes.length === 7))
        core.ls_command(op, bytes[5], bytes[6]);
    },
    takeMidiOut() {
      if (!pendingBytes) return new Uint8Array(0);
      const bytes = new Uint8Array(pendingBytes);
      let at = 0;
      for (let i = head; i < output.length; i++) {
        bytes.set(output[i], at);
        at += output[i].length;
      }
      output.length = head = pendingBytes = 0;
      return bytes;
    },
    stats() {
      return {
        nativeRate: rate,
        outputRate: rate,
        nativeFrames: frames,
        midiOutDroppedBytes: droppedBytes,
        oversample: 2,
        ...Object.fromEntries(names.map((n, i) => [n, core.ls_state(i)])),
      };
    },
    close() {
      closed = true;
      output.length = 0;
    },
  };
}
