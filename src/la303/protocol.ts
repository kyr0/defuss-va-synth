/**
 * Panel messages for one LA-303. The sequencer itself runs on the emulated NEC controller: the host presses its contacts
 * or writes its battery RAM, so a pattern sounds as the controller program plays it, not as a TypeScript sequencer
 * would. VERIFIED: tests/la303/protocol.test.ts covers the encodings, their bounds and the tie/slide boundary cases.
 */
export const LA303_CONTROLS = ['tune', 'cutoff', 'resonance', 'envMod', 'decay', 'accent', 'volume', 'waveform'] as const;
export type La303Control = typeof LA303_CONTROLS[number];
export type La303Patch = Record<La303Control, number>;
export type La303Step = { key: number; down?: boolean; up?: boolean; accent?: boolean; slide?: boolean; time?: 'note' | 'tie' | 'rest' };
export interface La303Status {
  running: boolean;
  dac: number;
  gate: boolean;
  accent: boolean;
  slide: boolean;
  leds: number;
  mode: number;
  track: number;
}

export const LA303_RAM_NIBBLES = 3072;
const id = [0xf0, 0x7d, 0x4c, 0x33] as const;
export const LA303_OP = {
  control: 1, tempo: 2, mode: 3, track: 4, run: 5, sync: 6, clock: 7, key: 8, panic: 9,
  pattern: 10, memory: 11, status: 12, statusReply: 13, readMemory: 14, memoryReply: 15, realtime: 16,
} as const;
export type La303Command = 'tempo' | 'mode' | 'track' | 'run' | 'sync' | 'clock' | 'panic' | 'status' | 'readMemory';
const bounds: Record<La303Command, readonly [number, number]> = {
  tempo: [40, 300], mode: [0, 3], track: [0, 6], run: [0, 1], sync: [0, 1], clock: [0, 1],
  panic: [0, 0], status: [0, 0], readMemory: [0, 0],
};
function valid(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
}
function checked(n: number, min: number, max: number, what: string): number {
  if (!valid(n, min, max)) throw new RangeError(`Invalid ${what}: expected ${min} through ${max}`);
  return n;
}
export function isLa303Patch(value: unknown): value is La303Patch {
  if (!value || typeof value !== 'object') return false;
  const patch = value as Partial<La303Patch>;
  return LA303_CONTROLS.every(key => valid(patch[key], 0, key === 'waveform' ? 1 : 127));
}
export function isLa303Step(value: unknown): value is La303Step {
  if (!value || typeof value !== 'object') return false;
  const step = value as La303Step;
  return valid(step.key, 0, 12) && [step.down, step.up, step.slide, step.accent].every(v => v === undefined || typeof v === 'boolean')
    && (step.time === undefined || step.time === 'note' || step.time === 'tie' || step.time === 'rest');
}
function packet(op: number, data: ArrayLike<number>): Uint8Array {
  const result = new Uint8Array(data.length + 6);
  result.set(id);
  result[4] = op;
  result.set(data, 5);
  result[result.length - 1] = 0xf7;
  return result;
}
export function la303Op(bytes: Uint8Array): number {
  return bytes.length >= 6 && bytes[0] === id[0] && bytes[1] === id[1] &&
    bytes[2] === id[2] && bytes[3] === id[3] && bytes[bytes.length - 1] === 0xf7 ? bytes[4]! : -1;
}
export function la303Control(name: La303Control, value: number): Uint8Array {
  const index = LA303_CONTROLS.indexOf(name);
  if (index < 0) throw new RangeError('Unknown LA-303 control');
  return packet(LA303_OP.control, [index, checked(value, 0, name === 'waveform' ? 1 : 127, name)]);
}
export function la303Patch(patch: La303Patch): Uint8Array[] {
  if (!isLa303Patch(patch)) throw new RangeError('Invalid LA-303 patch');
  return LA303_CONTROLS.map(key => la303Control(key, patch[key]));
}
export function la303Command(name: La303Command, value = 0): Uint8Array {
  if (!Object.hasOwn(bounds, name)) throw new RangeError('Unknown LA-303 command');
  const [min, max] = bounds[name];
  checked(value, min, max, name);
  return packet(LA303_OP[name], [value & 127, value >> 7]);
}
/** Adapt one complete Web MIDI message to the package's event transport, which carries channel messages and SysEx only.
 * Notes and controllers on `channel` (1-16, 0 = any) pass; the clock and transport bytes F8 FA FB FC travel as a SysEx
 * op the device hands to the engine's MIDI input; every other message is dropped (null). */
export function la303Midi(data: ArrayLike<number>, channel = 0): Uint8Array | null {
  const op = data[0]!;
  if (data.length === 1) return [0xf8, 0xfa, 0xfb, 0xfc].includes(op) ? packet(LA303_OP.realtime, [op & 15, 0]) : null;
  if (op < 0x80 || op >= 0xf0 || (channel && (op & 15) + 1 !== channel)) return null;
  if (![8, 9, 11].includes(op >> 4) || data.length !== 3 || data[1]! > 127 || data[2]! > 127) return null;
  return Uint8Array.from(data);
}
export function la303Key(index: number, down: boolean | 0 | 1): Uint8Array {
  checked(index, 0, 22, 'panel key');
  if (typeof down !== 'boolean' && down !== 0 && down !== 1) throw new RangeError('Invalid key pressure');
  return packet(LA303_OP.key, [index, Number(down)]);
}
/** Build the two 16-nibble rows used by the board. A slide bit belongs to the step leading into the next pitch. */
export function la303Pattern(group: number, section: number, pattern: number, steps: readonly La303Step[], triplet = false): Uint8Array {
  checked(group, 0, 3, 'group');
  checked(section, 0, 1, 'section');
  checked(pattern, 0, 7, 'pattern');
  const max = triplet ? 15 : 16;
  if (typeof triplet !== 'boolean' || !Array.isArray(steps) || steps.length > max || !Array.from(steps).every(isLa303Step))
    throw new RangeError('Invalid LA-303 pattern');
  const body = new Uint8Array(35);
  body.set([group, section, pattern]);
  const pitches = body.subarray(3, 19), flags = body.subarray(19);
  pitches.fill(15);
  let sustained: La303Step | undefined;
  // The hardware loops. A tie on beat one carries the last sounding note across the wrap.
  if (steps[0]?.time === 'tie') {
    for (let i = steps.length - 1; i >= 0; --i) {
      const previous = steps[i]!;
      if (previous.time === 'tie') continue;
      if (previous.time !== 'rest') sustained = previous;
      break;
    }
  }
  for (let i = 0; i < steps.length; ++i) {
    const step: La303Step = steps[i]!;
    if (step.time === 'rest') { sustained = undefined; continue; }
    if (step.time !== 'tie') sustained = step;
    if (!sustained) continue;
    pitches[i] = sustained.key;
    const slide = sustained.slide || steps[(i + 1) % steps.length]!.time === 'tie';
    flags[i] = Number(!!sustained.down) | Number(!!sustained.up) << 1 | Number(!!sustained.accent) << 2 | Number(!!slide) << 3;
  }
  if (steps.length < max) pitches[steps.length] = 14;
  if (triplet) pitches[15] = 13;
  return packet(LA303_OP.pattern, body);
}
export function validLa303Ram(ram: ArrayLike<number>): boolean {
  if (ram.length !== LA303_RAM_NIBBLES) return false;
  for (let i = 0; i < ram.length; i++) if (!valid(ram[i], 0, 15)) return false;
  return true;
}
export function la303Memory(ram: ArrayLike<number>): Uint8Array {
  if (!validLa303Ram(ram)) throw new RangeError('LA-303 battery memory requires 3072 nibbles');
  return packet(LA303_OP.memory, ram);
}
export function la303MemoryReply(ram: Uint8Array): Uint8Array { return packet(LA303_OP.memoryReply, ram); }
export function decodeLa303Memory(bytes: Uint8Array): Uint8Array | null {
  if (la303Op(bytes) !== LA303_OP.memoryReply) return null;
  const data = bytes.subarray(5, -1);
  return validLa303Ram(data) ? data.slice() : null;
}
export function la303StatusReply(s: La303Status): Uint8Array {
  return packet(LA303_OP.statusReply, [Number(s.running), s.dac, Number(s.gate), Number(s.accent), Number(s.slide),
    s.leds & 127, (s.leds >>> 7) & 127, (s.leds >>> 14) & 127, s.mode, s.track]);
}
export function decodeLa303Status(bytes: Uint8Array): La303Status | null {
  if (la303Op(bytes) !== LA303_OP.statusReply || bytes.length !== 16) return null;
  const [, , , , , run, dac, gate, accent, slide, lo, mid, hi, mode, track] = bytes;
  if (run > 1 || dac > 63 || gate > 1 || accent > 1 || slide > 1 || mode > 3 || track > 6 || (lo | mid | hi) > 127) return null;
  return { running: !!run, dac, gate: !!gate, accent: !!accent, slide: !!slide, leds: lo | mid << 7 | hi << 14, mode, track };
}
