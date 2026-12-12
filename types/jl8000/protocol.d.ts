/**
 * The messages between the page and the emulated JL8000: the emulator's remote SysEx (manufacturer 0x7D,
 * vendor/gearmulator jeLib/sysexRemoteControl: display, LEDs, buttons, pots) and original vendor DT1/RQ1 for the temporary
 * performance. Pure functions only; the page and the tests share them.
 */
/** MIDI channel 15: the JL8000's Remote Control channel, set at power-on. Notes there play like its own keyboard
 *  (key mode, arpeggiator, RPS). VERIFIED: (offline probe) a note on channel 15 is silent until DT1 00 00 00 09 = 14,
 *  then sounds and is echoed on MIDI out like a key. */
export declare const REMOTE = 14;
/** MIDI channel 16, the default Performance Control channel: program changes there select performances. */
export declare const PERFORM = 15;
export declare const button: (code: number, down: boolean) => Uint8Array<ArrayBuffer>;
/** A pot's A/D value, 0-1023 (vendor/gearmulator jeLib/je8086devices.h FaderType names the pots). */
export declare function pot(fader: number, value: number): Uint8Array;
/** Original vendor DT1 to device ID 17 (0x10), model 00 06 (JL8000 owner's manual, MIDI implementation p.117-121). */
export declare const dt1: (at: number, data: readonly number[]) => Uint8Array<ArrayBuffer>;
export declare const rq1: (at: number, size: number) => Uint8Array<ArrayBuffer>;
/** The temporary performance (p.122-123): its common block, both parts and both patches. Addresses are 7-bit. */
export declare const BLOCKS: {
    readonly common: {
        readonly at: number;
        readonly size: 36;
    };
    readonly upperPart: {
        readonly at: number;
        readonly size: 7;
    };
    readonly lowerPart: {
        readonly at: number;
        readonly size: 7;
    };
    readonly upper: {
        readonly at: number;
        readonly size: 239;
    };
    readonly lower: {
        readonly at: number;
        readonly size: 239;
    };
};
export type Block = keyof typeof BLOCKS;
/** A patch's first bytes, up to the last one a knob or slider shows (panel.tsx data-param, and the LFO 2 depth's 0x14,
 *  0x1a, 0x2d and 0x35): a knob sync asks for these only, since the reply takes the MIDI line 0.32 ms a byte.
 *  VERIFIED: in Chromium a whole patch (239 bytes) came back about 55 ms after these 0x47, on both firmware images. */
export declare const KNOB_BYTES = 71;
export type Performance = Record<Block, number[]>;
/** System parameter Remote Control Channel (p.121, 00 00 00 09). */
export declare const remoteChannel: () => Uint8Array<ArrayBuffer>;
/** Writes a DT1's data into the blocks it covers; returns whether it touched any. Packed this way, a 7-bit address
 *  plus n is the integer sum while the low two bytes do not overflow, which no block here reaches. */
export declare function absorb(into: Partial<Performance>, at: number, data: readonly number[]): boolean;
export declare const complete: (p: Partial<Performance>) => p is Performance;
/** The DT1 messages that put a performance into the temporary area, data split to at most 128 bytes each. */
export declare function performanceDt1(p: Performance): Uint8Array[];
export declare const requests: () => Uint8Array<ArrayBuffer>[];
/** The ASCII name in a block's first 16 bytes (performance common, patch). */
export declare const nameOf: (bytes: readonly number[]) => string;
/** One parsed DT1 to model 00 06 with a valid checksum, or null. */
export declare function parseDt1(m: Uint8Array): {
    at: number;
    data: number[];
} | null;
/**
 * Splits an engine MIDI-out stream into messages. The engine writes whole messages, a system real-time byte as
 * three bytes (wasmApi gearmulator_wasm_api.cpp), so a status from 0xF1 up is skipped with the data bytes after it.
 */
export declare function messages(bytes: Uint8Array): Generator<Uint8Array>;
/** The display: 40 DD RAM bytes, two lines of 20 of which 16 show (upstream jeJucePlugin/jeLcd.cpp). */
export declare const lcdLines: (ddram: ArrayLike<number>) => number[][];
export declare const LED_PLACE: Map<number, [number, number]>;
export declare const lit: (latches: ArrayLike<number>, led: number) => boolean;
/** What a message from the engine means to the page. */
export type Out = {
    kind: 'lcd';
    ddram: number[];
} | {
    kind: 'cgram';
    data: number[];
} | {
    kind: 'leds';
    latches: number[];
} | {
    kind: 'dt1';
    at: number;
    data: number[];
} | {
    kind: 'note';
    note: number;
    on: boolean;
} | null;
export declare function decode(m: Uint8Array): Out;
