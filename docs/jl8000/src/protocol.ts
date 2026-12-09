/**
 * The messages between the page and the emulated JL8000: the emulator's remote SysEx (manufacturer 0x7D,
 * vendor/gearmulator jeLib/sysexRemoteControl: display, LEDs, buttons, pots) and original vendor DT1/RQ1 for the temporary
 * performance. Pure functions only; the page and the tests share them.
 */

/** MIDI channel 15: the JL8000's Remote Control channel, set at power-on. Notes there play like its own keyboard
 *  (key mode, arpeggiator, RPS). VERIFIED: (offline probe) a note on channel 15 is silent until DT1 00 00 00 09 = 14,
 *  then sounds and is echoed on MIDI out like a key. */
export const REMOTE = 14;
/** MIDI channel 16, the default Performance Control channel: program changes there select performances. */
export const PERFORM = 15;

export const button = (code: number, down: boolean) =>
  Uint8Array.of(0xf0, 0x7d, 2, (code >> 12) & 15, (code >> 8) & 15, (code >> 4) & 15, code & 15, down ? 1 : 0, 0xf7);
/** A pot's A/D value, 0-1023 (vendor/gearmulator jeLib/je8086devices.h FaderType names the pots). */
export function pot(fader: number, value: number): Uint8Array {
  const v = Math.max(0, Math.min(1023, Math.round(value)));
  return Uint8Array.of(0xf0, 0x7d, 3, fader >> 4, fader & 15, v >> 8, (v >> 4) & 15, v & 15, 0xf7);
}

const sum7 = (bytes: readonly number[]) => (128 - (bytes.reduce((a, b) => a + b, 0) % 128)) % 128;
const seven = (n: number) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
const address = (a: readonly number[]) => (a[0]! << 21) | (a[1]! << 14) | (a[2]! << 7) | a[3]!;
/** Original vendor DT1 to device ID 17 (0x10), model 00 06 (JL8000 owner's manual, MIDI implementation p.117-121). */
export const dt1 = (at: number, data: readonly number[]) =>
  Uint8Array.of(0xf0, 0x41, 0x10, 0x00, 0x06, 0x12, ...seven(at), ...data, sum7([...seven(at), ...data]), 0xf7);
export const rq1 = (at: number, size: number) =>
  Uint8Array.of(0xf0, 0x41, 0x10, 0x00, 0x06, 0x11, ...seven(at), ...seven(size), sum7([...seven(at), ...seven(size)]), 0xf7);

/** The temporary performance (p.122-123): its common block, both parts and both patches. Addresses are 7-bit. */
export const BLOCKS = {
  common: { at: address([1, 0, 0, 0]), size: 0x24 },
  upperPart: { at: address([1, 0, 0x10, 0]), size: 7 },
  lowerPart: { at: address([1, 0, 0x11, 0]), size: 7 },
  upper: { at: address([1, 0, 0x40, 0]), size: 239 },
  lower: { at: address([1, 0, 0x42, 0]), size: 239 },
} as const;
export type Block = keyof typeof BLOCKS;
/** A patch's first bytes, up to the last one a knob or slider shows (panel.tsx data-param, and the LFO 2 depth's 0x14,
 *  0x1a, 0x2d and 0x35): a knob sync asks for these only, since the reply takes the MIDI line 0.32 ms a byte.
 *  VERIFIED: in Chromium a whole patch (239 bytes) came back about 55 ms after these 0x47, on both firmware images. */
export const KNOB_BYTES = 0x47;
export type Performance = Record<Block, number[]>;
/** System parameter Remote Control Channel (p.121, 00 00 00 09). */
export const remoteChannel = () => dt1(9, [REMOTE]);

/** Writes a DT1's data into the blocks it covers; returns whether it touched any. Packed this way, a 7-bit address
 *  plus n is the integer sum while the low two bytes do not overflow, which no block here reaches. */
export function absorb(into: Partial<Performance>, at: number, data: readonly number[]): boolean {
  let touched = false;
  for (const [name, block] of Object.entries(BLOCKS) as [Block, (typeof BLOCKS)[Block]][])
    for (let i = 0; i < data.length; i++) {
      const index = at + i - block.at;
      if (index < 0 || index >= block.size) continue;
      (into[name] ??= Array.from({ length: block.size }, () => -1))[index] = data[i]!;
      touched = true;
    }
  return touched;
}
export const complete = (p: Partial<Performance>): p is Performance =>
  (Object.keys(BLOCKS) as Block[]).every((b) => p[b]?.length === BLOCKS[b].size && p[b]!.every((v) => v >= 0 && v <= 127));

/** The DT1 messages that put a performance into the temporary area, data split to at most 128 bytes each. */
export function performanceDt1(p: Performance): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (const name of Object.keys(BLOCKS) as Block[])
    for (let i = 0; i < BLOCKS[name].size; i += 128) out.push(dt1(BLOCKS[name].at + i, p[name].slice(i, i + 128)));
  return out;
}
export const requests = () => (Object.keys(BLOCKS) as Block[]).map((b) => rq1(BLOCKS[b].at, BLOCKS[b].size));
/** The ASCII name in a block's first 16 bytes (performance common, patch). */
export const nameOf = (bytes: readonly number[]) => String.fromCharCode(...bytes.slice(0, 16).map((c) => (c >= 32 && c < 127 ? c : 32))).trim();

/** One parsed DT1 to model 00 06 with a valid checksum, or null. */
export function parseDt1(m: Uint8Array): { at: number; data: number[] } | null {
  if (m.length < 12 || m[0] !== 0xf0 || m[1] !== 0x41 || m[3] !== 0 || m[4] !== 6 || m[5] !== 0x12 || m.at(-1) !== 0xf7) return null;
  const body = [...m.subarray(6, -2)];
  if (body.some((b) => b > 127) || sum7(body) !== m.at(-2)) return null;
  return { at: address(body), data: body.slice(4) };
}

/**
 * Splits an engine MIDI-out stream into messages. The engine writes whole messages, a system real-time byte as
 * three bytes (wasmApi gearmulator_wasm_api.cpp), so a status from 0xF1 up is skipped with the data bytes after it.
 */
export function* messages(bytes: Uint8Array): Generator<Uint8Array> {
  for (let i = 0; i < bytes.length; ) {
    const s = bytes[i]!;
    if (s === 0xf0) { const end = bytes.indexOf(0xf7, i); if (end < 0) return; yield bytes.subarray(i, end + 1); i = end + 1; }
    else if (s >= 0x80 && s < 0xf0) { const n = (s & 0xe0) === 0xc0 ? 2 : 3; yield bytes.subarray(i, i + n); i += n; }
    else { i++; while (i < bytes.length && bytes[i]! < 0x80) i++; }
  }
}

/** The display: 40 DD RAM bytes, two lines of 20 of which 16 show (upstream jeJucePlugin/jeLcd.cpp). */
export const lcdLines = (ddram: ArrayLike<number>) => [Array.from({ length: 16 }, (_, i) => ddram[i]!), Array.from({ length: 16 }, (_, i) => ddram[20 + i]!)];

/**
 * LED number → (latch, bit). The panel's 16 LED scan rows (jp8000-firmware-oss free/data/ui.py LED_MATRIX, row by
 * row, bit 0 first) arrive as latches 8-23. VERIFIED: (probe) the LFO1 waveform LEDs 0-2 step through latch 18 bits
 * 3-5, the OSC1 waveform LEDs 7-8 through latch 19, PERFORM (42) is latch 9 bit 7.
 */
const MATRIX: Record<number, (number | null)[]> = {
  0: [14, 18, null, 19, 21], 1: [45, 48, 20, 17, 22, null, null, 42], 2: [44, 47, 50, 16, 24], 3: [43, 46, 49, 15, 23],
  8: [30, 31, 32, 25, 26, 27, 28, 39], 9: [35, 36, 40, 41, 34, 33, 29, 38], 10: [5, 6, 4, 0, 1, 2, 3, 37],
  11: [7, 8, 9, 10, 11, 12, 13], 12: [68, 69, 53, 56], 13: [64, 61, 67, 55, 57], 14: [63, 60, 66, 54, 52],
  15: [62, 59, 65, 58, 51, null, null, 70],
};
export const LED_PLACE = new Map<number, [number, number]>(
  Object.entries(MATRIX).flatMap(([row, leds]) => leds.flatMap((n, bit) => (n === null ? [] : [[n, [+row + 8, bit] as [number, number]]]))),
);
export const lit = (latches: ArrayLike<number>, led: number) => { const p = LED_PLACE.get(led); return !!p && ((latches[p[0]]! >> p[1]) & 1) === 1; };

/** What a message from the engine means to the page. */
export type Out =
  | { kind: 'lcd'; ddram: number[] }
  | { kind: 'cgram'; data: number[] }
  | { kind: 'leds'; latches: number[] }
  | { kind: 'dt1'; at: number; data: number[] }
  | { kind: 'note'; note: number; on: boolean }
  | null;
export function decode(m: Uint8Array): Out {
  if (m[0] === 0xf0 && m[1] === 0x7d) {
    const body = [...m.subarray(3, -1)];
    if (m[2] === 1 && body.length === 40) return { kind: 'lcd', ddram: body };
    if (m[2] === 0 && body.length === 64) return { kind: 'cgram', data: body };
    if (m[2] === 6 && body.length === 64) return { kind: 'leds', latches: Array.from({ length: 32 }, (_, r) => (body[2 * r]! << 4) | body[2 * r + 1]!) };
    return null;
  }
  const d = parseDt1(m);
  if (d) return { kind: 'dt1', ...d };
  const type = m[0]! & 0xf0;
  if (type === 0x90 || type === 0x80) return { kind: 'note', note: m[1]!, on: type === 0x90 && m[2]! > 0 };
  return null;
}
