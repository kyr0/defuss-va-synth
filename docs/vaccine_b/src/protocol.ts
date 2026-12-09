/**
 * The Vaccine B's MIDI, as its microcontroller speaks it (vendor/gearmulator virusLib/microcontroller.cpp): a single
 * is 256 bytes, page A then page B, and travels as a SysEx dump; one parameter changes with a three-byte SysEx.
 * Why the page does this itself: the emulator replaces the original microcontroller, which ran the panel, with its own
 * MIDI implementation, so there is no panel firmware to drive as on the JL8000. The page reads the patch and writes
 * parameters the way an editor would. VERIFIED: protocol.test.ts reads ROM singles, the edit buffer after a program
 * change, and page A and page B changes back from the real engine.
 */
const HEADER = [0xf0, 0x00, 0x20, 0x33, 0x01] as const;
/** Omni: every device ID answers it. */
export const DEVICE = 0x10;
/** The single-mode edit buffer: program 0x40 of bank 0, and the part of a parameter change in single mode. */
export const EDIT = 0x40;
export const PAGE_A = 0x70, PAGE_B = 0x71;
export type Page = typeof PAGE_A | typeof PAGE_B;
/** Banks: 0 the edit buffer, 1-2 the RAM banks A and B, 3-8 the ROM banks C-H. */
export const BANKS = 8;
export const BANK_NAMES = 'ABCDEFGH';
export const NAME_AT = 128 + 112, NAME_LENGTH = 10;

export const requestSingle = (bank: number, program: number) => Uint8Array.of(...HEADER, DEVICE, 0x30, bank, program, 0xf7);
export const paramChange = (page: Page, index: number, value: number) => Uint8Array.of(...HEADER, DEVICE, page, EDIT, index, value & 127, 0xf7);
export const programChange = (program: number) => Uint8Array.of(0xc0, program & 127);
/** Bank select (CC 32, the LSB) picks banks 1-8 for the next program change. */
export const bankSelect = (bank: number) => Uint8Array.of(0xb0, 32, bank);

export type Single = { bank: number; program: number; data: number[] };
const sum = (bytes: ArrayLike<number>, from: number, to: number) => { let s = 0; for (let i = from; i < to; i++) s += bytes[i]!; return s & 127; };

/** A single dump (type 0x10) with its 256 bytes and a correct checksum, or null. */
export function parseSingle(m: ArrayLike<number>): Single | null {
  if (m.length < 9 + 256 + 2 || HEADER.some((b, i) => m[i] !== b) || m[6] !== 0x10) return null;
  if (m[9 + 256] !== sum(m, 5, 9 + 256)) return null;
  return { bank: m[7]!, program: m[8]!, data: Array.from({ length: 256 }, (_, i) => m[9 + i]!) };
}
/** The dump that stores `data` at bank/program (bank 0, program 0x40: the edit buffer, which plays it). */
export function singleDump(bank: number, program: number, data: ArrayLike<number>): Uint8Array {
  const body = [...HEADER, DEVICE, 0x10, bank, program, ...Array.from(data, (v) => v & 127)];
  return Uint8Array.from([...body, sum(body, 5, body.length), 0xf7]);
}
export const nameOf = (data: ArrayLike<number>) =>
  String.fromCharCode(...Array.from({ length: NAME_LENGTH }, (_, i) => data[NAME_AT + i]!).map((c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();

/** Whole messages from a MIDI byte stream: SysEx to F7, channel messages by their status byte. */
export function* messages(bytes: Uint8Array): Generator<Uint8Array> {
  for (let at = 0; at < bytes.length;) {
    const status = bytes[at]!;
    if (status === 0xf0) { const end = bytes.indexOf(0xf7, at); if (end < 0) return; yield bytes.subarray(at, end + 1); at = end + 1; continue; }
    if (status < 0x80) { at++; continue; }
    const length = (status & 0xf0) === 0xc0 || (status & 0xf0) === 0xd0 ? 2 : status >= 0xf0 ? 1 : 3;
    yield bytes.subarray(at, at + length); at += length;
  }
}
