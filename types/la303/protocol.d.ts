/**
 * Panel messages for one LA-303. The sequencer itself runs on the emulated NEC controller: the host presses its contacts
 * or writes its battery RAM, so a pattern sounds as the controller program plays it, not as a TypeScript sequencer
 * would. VERIFIED: tests/la303/protocol.test.ts covers the encodings, their bounds and the tie/slide boundary cases.
 */
export declare const LA303_CONTROLS: readonly ["tune", "cutoff", "resonance", "envMod", "decay", "accent", "volume", "waveform"];
export type La303Control = typeof LA303_CONTROLS[number];
export type La303Patch = Record<La303Control, number>;
export type La303Step = {
    key: number;
    down?: boolean;
    up?: boolean;
    accent?: boolean;
    slide?: boolean;
    time?: 'note' | 'tie' | 'rest';
};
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
export declare const LA303_RAM_NIBBLES = 3072;
export declare const LA303_OP: {
    readonly control: 1;
    readonly tempo: 2;
    readonly mode: 3;
    readonly track: 4;
    readonly run: 5;
    readonly sync: 6;
    readonly clock: 7;
    readonly key: 8;
    readonly panic: 9;
    readonly pattern: 10;
    readonly memory: 11;
    readonly status: 12;
    readonly statusReply: 13;
    readonly readMemory: 14;
    readonly memoryReply: 15;
    readonly realtime: 16;
};
export type La303Command = 'tempo' | 'mode' | 'track' | 'run' | 'sync' | 'clock' | 'panic' | 'status' | 'readMemory';
export declare function isLa303Patch(value: unknown): value is La303Patch;
export declare function isLa303Step(value: unknown): value is La303Step;
export declare function la303Op(bytes: Uint8Array): number;
export declare function la303Control(name: La303Control, value: number): Uint8Array;
export declare function la303Patch(patch: La303Patch): Uint8Array[];
export declare function la303Command(name: La303Command, value?: number): Uint8Array;
/** Adapt one complete Web MIDI message to the package's event transport, which carries channel messages and SysEx only.
 * Notes and controllers on `channel` (1-16, 0 = any) pass; the clock and transport bytes F8 FA FB FC travel as a SysEx
 * op the device hands to the engine's MIDI input; every other message is dropped (null). */
export declare function la303Midi(data: ArrayLike<number>, channel?: number): Uint8Array | null;
export declare function la303Key(index: number, down: boolean | 0 | 1): Uint8Array;
/** Build the two 16-nibble rows used by the board. A slide bit belongs to the step leading into the next pitch. */
export declare function la303Pattern(group: number, section: number, pattern: number, steps: readonly La303Step[], triplet?: boolean): Uint8Array;
export declare function validLa303Ram(ram: ArrayLike<number>): boolean;
export declare function la303Memory(ram: ArrayLike<number>): Uint8Array;
export declare function la303MemoryReply(ram: Uint8Array): Uint8Array;
export declare function decodeLa303Memory(bytes: Uint8Array): Uint8Array | null;
export declare function la303StatusReply(s: La303Status): Uint8Array;
export declare function decodeLa303Status(bytes: Uint8Array): La303Status | null;
