import commandNumbers from './commands.json' with { type: 'json' };
import panel from './panel.json' with { type: 'json' };

/** Panel values use 0..127 for sliders and zero-based positions for switches. */
export const LS101_PANEL = panel;
export type Ls101Parameter = keyof typeof LS101_PANEL;
export type Ls101Patch = Record<Ls101Parameter, number>;
export const LS101_KEYS = Object.keys(panel) as Ls101Parameter[];
export const LS101_INIT = Object.fromEntries(LS101_KEYS.map((k) => [k, panel[k].initial])) as Ls101Patch;
export function isLs101Patch(p: unknown): p is Ls101Patch {
  if (!p || typeof p !== 'object') return false;
  return LS101_KEYS.every((k) => {
    const v = (p as Partial<Ls101Patch>)[k];
    return (
      typeof v === 'number' &&
      Number.isInteger(v) &&
      v >= 0 &&
      v <= (panel[k].choices.length - 1 < 0 ? 127 : panel[k].choices.length - 1)
    );
  });
}
function integer(v: number, max: number) {
  if (!Number.isInteger(v) || v < 0 || v > max) throw new RangeError(`Expected an integer from 0 to ${max}`);
  return v;
}
export function ls101Control(key: Ls101Parameter, value: number): Uint8Array {
  const { cc, choices } = panel[key],
    n = choices.length;
  integer(value, n ? n - 1 : 127);
  return Uint8Array.of(0xb0, cc, n ? Math.round((127 * value) / (n - 1)) : value);
}
export function ls101Patch(p: Ls101Patch): Uint8Array[] {
  if (!isLs101Patch(p)) throw new RangeError('Invalid LS-101 patch');
  return LS101_KEYS.map((k) => ls101Control(k, p[k]));
}
/** Project-local educational SysEx namespace, distinct from the firmware models' panel messages. */
export const LS101_ID = [0xf0, 0x7d, 0x53, 0x31] as const;
export const LS101_OP = commandNumbers;
export type Ls101Command = Exclude<keyof typeof LS101_OP, 'cv' | 'pattern' | 'traceReply' | 'jacks'>;
export function ls101Command(command: Ls101Command, value = 0): Uint8Array {
  const max =
    command === 'arp'
      ? 3
      : command === 'gate' || command === 'clockSource'
        ? 2
        : ['legato', 'hold', 'transposeKey', 'clockEdge', 'trace', 'mark', 'monitorCV'].includes(command)
          ? 1
          : 0;
  return Uint8Array.of(...LS101_ID, LS101_OP[command], integer(value, max), 0xf7);
}
export function ls101CV(volts: number): Uint8Array {
  if (!Number.isFinite(volts) || volts < 0 || volts > 7) throw new RangeError('CV input is 0..7 V');
  const v = Math.round((volts * 16383) / 7);
  return Uint8Array.of(...LS101_ID, LS101_OP.cv, v & 127, v >> 7, 0xf7);
}
export type Ls101Step = { note: number | null; legato?: boolean };
/** Absolute pitch, including the register at entry. The sequencer stores six-bit pitches on the keyboard DAC: MIDI 41..104.
 *  An out-of-range step throws here, at the caller, never later in the render path. */
export function ls101Pattern(steps: readonly Ls101Step[]): Uint8Array {
  if (!Array.isArray(steps) || steps.length > 100) throw new RangeError('A sequence holds at most 100 steps');
  const data: number[] = [];
  for (const step of steps) {
    if (
      !step ||
      (step.note !== null && (!Number.isInteger(step.note) || step.note < 41 || step.note > 104)) ||
      (step.legato !== undefined && typeof step.legato !== 'boolean')
    )
      throw new RangeError('Invalid sequence step');
    const code = step.note === null ? 0 : step.note + 13;
    data.push(code & 127, (code >> 7) | (step.legato && code ? 2 : 0));
  }
  return Uint8Array.of(...LS101_ID, LS101_OP.pattern, ...data, 0xf7);
}
export function decodeLs101Pattern(bytes: Uint8Array): Ls101Step[] | undefined {
  if (!isLs101Message(bytes) || bytes[4] !== LS101_OP.pattern || bytes.length % 2 || bytes.length > 206) return;
  const steps: Ls101Step[] = [];
  for (let i = 5; i < bytes.length - 1; i += 2) {
    const hi = bytes[i + 1],
      code = bytes[i] + ((hi & 1) << 7);
    if (hi > 3 || bytes[i] > 127 || code > 152 || (!code && hi)) return;
    steps.push({ note: code ? code - 13 : null, legato: !!(hi & 2) });
  }
  return steps;
}
export function isLs101Message(bytes: Uint8Array): boolean {
  return bytes.length >= 6 && LS101_ID.every((v, i) => bytes[i] === v) && bytes[bytes.length - 1] === 0xf7;
}
/** Adapt one complete Web MIDI message to the package's channel-message/SysEx event transport. */
export function ls101Midi(data: ArrayLike<number>, channel = 0): Uint8Array | null {
  const op = data[0];
  if (data.length === 1) {
    const command = ({ 0xf8: 'midiTick', 0xfa: 'start', 0xfb: 'continue', 0xfc: 'stop' } as const)[
      op as 0xf8 | 0xfa | 0xfb | 0xfc
    ];
    return command ? ls101Command(command) : null;
  }
  if (op < 0x80 || op >= 0xf0 || (channel && (op & 15) + 1 !== channel)) return null;
  const kind = op >> 4;
  if (![8, 9, 11, 14].includes(kind) || data.length !== 3 || data[1] > 127 || data[2] > 127) return null;
  return Uint8Array.from(data);
}

/** VERIFIED: traces carry the actual dispatch frame. Seven-bit framing lets one MIDI buffer carry several replies. */
export function encodeLs101Trace(frame: number, packet: Uint8Array): Uint8Array {
  const data = new Uint8Array(14 + packet.length * 2);
  data.set(LS101_ID);
  data[4] = LS101_OP.traceReply;
  for (let i = 5; i < 13; i++) {
    data[i] = frame % 128;
    frame = Math.floor(frame / 128);
  }
  for (let i = 0; i < packet.length; i++) {
    data[13 + i * 2] = packet[i] & 127;
    data[14 + i * 2] = packet[i] >> 7;
  }
  data[data.length - 1] = 0xf7;
  return data;
}
export function decodeLs101Trace(bytes: Uint8Array): { frame: number; bytes: Uint8Array } | undefined {
  if (!isLs101Message(bytes) || bytes[4] !== LS101_OP.traceReply || bytes.length < 16 || bytes.length % 2) return;
  let frame = 0;
  for (let i = 12; i >= 5; i--) frame = frame * 128 + bytes[i];
  if (!Number.isSafeInteger(frame)) return;
  const packet = new Uint8Array((bytes.length - 14) / 2);
  for (let i = 0; i < packet.length; i++) packet[i] = bytes[13 + 2 * i] + 128 * bytes[14 + 2 * i];
  return { frame, bytes: packet };
}

/** A virtual jack transition from monitorCV, timestamped in output frames from the instrument epoch. */
export function decodeLs101Jacks(bytes: Uint8Array): { frame: number; cv: number; gate: number } | undefined {
  if (!isLs101Message(bytes) || bytes[4] !== LS101_OP.jacks || bytes.length !== 16) return;
  let frame = 0;
  for (let i = 12; i >= 5; i--) frame = frame * 128 + bytes[i];
  if (!Number.isSafeInteger(frame) || bytes[13] > 60 || bytes[14] > 1) return;
  return { frame, cv: bytes[13] / 12, gate: 12 * bytes[14] };
}
export function encodeLs101Jacks(frame: number, state: number): Uint8Array {
  const b = Uint8Array.of(...LS101_ID, LS101_OP.jacks, 0, 0, 0, 0, 0, 0, 0, 0, state & 127, state >> 7, 0xf7);
  for (let i = 5; i < 13; i++) {
    b[i] = frame % 128;
    frame = Math.floor(frame / 128);
  }
  return b;
}
