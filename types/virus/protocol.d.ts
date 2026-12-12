/** Omni: every device ID answers it. */
export declare const DEVICE = 16;
/** The single-mode edit buffer: program 0x40 of bank 0, and the part of a parameter change in single mode. */
export declare const EDIT = 64;
export declare const PAGE_A = 112, PAGE_B = 113;
export type Page = typeof PAGE_A | typeof PAGE_B;
/** Banks: 0 the edit buffer, 1-2 the RAM banks A and B, 3-8 the ROM banks C-H. */
export declare const BANKS = 8;
export declare const BANK_NAMES = "ABCDEFGH";
export declare const NAME_AT: number, NAME_LENGTH = 10;
export declare const requestSingle: (bank: number, program: number) => Uint8Array<ArrayBuffer>;
export declare const paramChange: (page: Page, index: number, value: number) => Uint8Array<ArrayBuffer>;
export declare const programChange: (program: number) => Uint8Array<ArrayBuffer>;
/** Bank select (CC 32, the LSB) picks banks 1-8 for the next program change. */
export declare const bankSelect: (bank: number) => Uint8Array<ArrayBuffer>;
export type Single = {
    bank: number;
    program: number;
    data: number[];
};
/** A single dump (type 0x10) with its 256 bytes and a correct checksum, or null. */
export declare function parseSingle(m: ArrayLike<number>): Single | null;
/** The dump that stores `data` at bank/program (bank 0, program 0x40: the edit buffer, which plays it). */
export declare function singleDump(bank: number, program: number, data: ArrayLike<number>): Uint8Array;
export declare const nameOf: (data: ArrayLike<number>) => string;
/** Whole messages from a MIDI byte stream: SysEx to F7, channel messages by their status byte. */
export declare function messages(bytes: Uint8Array): Generator<Uint8Array>;
