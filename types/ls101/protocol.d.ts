/** Panel values use 0..127 for sliders and zero-based positions for switches. */
export declare const LS101_PANEL: {
    lfoRate: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    lfoWave: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: string[];
    };
    range: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: string[];
    };
    vcoMod: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    width: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    pwm: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: string[];
    };
    pulse: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    saw: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    sub: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    noise: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    subMode: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: string[];
    };
    cutoff: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    resonance: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    vcfEnv: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    vcfMod: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    keyFollow: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    vcaMode: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: string[];
    };
    trigger: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: string[];
    };
    attack: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    decay: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    sustain: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    release: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    tune: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    octave: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: string[];
    };
    porta: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: string[];
    };
    portaTime: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    bendVco: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    bendVcf: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    leverMod: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
    volume: {
        cc: number;
        label: string;
        group: string;
        initial: number;
        choices: never[];
    };
};
export type Ls101Parameter = keyof typeof LS101_PANEL;
export type Ls101Patch = Record<Ls101Parameter, number>;
export declare const LS101_KEYS: Ls101Parameter[];
export declare const LS101_INIT: Ls101Patch;
export declare function isLs101Patch(p: unknown): p is Ls101Patch;
export declare function ls101Control(key: Ls101Parameter, value: number): Uint8Array;
export declare function ls101Patch(p: Ls101Patch): Uint8Array[];
/** Project-local educational SysEx namespace, distinct from the firmware models' panel messages. */
export declare const LS101_ID: readonly [240, 125, 83, 49];
export declare const LS101_OP: {
    load: number;
    play: number;
    rest: number;
    legato: number;
    tie: number;
    hold: number;
    transposeKey: number;
    arp: number;
    clockSource: number;
    clockEdge: number;
    midiTick: number;
    start: number;
    continue: number;
    stop: number;
    cv: number;
    disconnectCV: number;
    gate: number;
    panic: number;
    pattern: number;
    readPattern: number;
    trace: number;
    mark: number;
    traceReply: number;
    releaseAll: number;
    monitorCV: number;
    jacks: number;
};
export type Ls101Command = Exclude<keyof typeof LS101_OP, 'cv' | 'pattern' | 'traceReply' | 'jacks'>;
export declare function ls101Command(command: Ls101Command, value?: number): Uint8Array;
export declare function ls101CV(volts: number): Uint8Array;
export type Ls101Step = {
    note: number | null;
    legato?: boolean;
};
/** Absolute pitch, including the register at entry. The sequencer stores six-bit pitches on the keyboard DAC: MIDI 41..104.
 *  An out-of-range step throws here, at the caller, never later in the render path. */
export declare function ls101Pattern(steps: readonly Ls101Step[]): Uint8Array;
export declare function decodeLs101Pattern(bytes: Uint8Array): Ls101Step[] | undefined;
export declare function isLs101Message(bytes: Uint8Array): boolean;
/** Adapt one complete Web MIDI message to the package's channel-message/SysEx event transport. */
export declare function ls101Midi(data: ArrayLike<number>, channel?: number): Uint8Array | null;
/** VERIFIED: traces carry the actual dispatch frame. Seven-bit framing lets one MIDI buffer carry several replies. */
export declare function encodeLs101Trace(frame: number, packet: Uint8Array): Uint8Array;
export declare function decodeLs101Trace(bytes: Uint8Array): {
    frame: number;
    bytes: Uint8Array;
} | undefined;
/** A virtual jack transition from monitorCV, timestamped in output frames from the instrument epoch. */
export declare function decodeLs101Jacks(bytes: Uint8Array): {
    frame: number;
    cv: number;
    gate: number;
} | undefined;
export declare function encodeLs101Jacks(frame: number, state: number): Uint8Array;
