import { type Overlap } from './la303/overlap.ts';
import { VaSynth } from './synth.ts';
import type { ScheduledMidi } from './transport/events.ts';
export type InstrumentModel = 'jp8000' | 'virus-b' | 'ls101' | 'la303';
/** One parameter, as defuss-audio-processors' ParamSpec: whole numbers from min to max; `values` names them from 0. */
export interface InstrumentParam {
    readonly name: string;
    /** The instrument's own name for it, for a host's label. */
    readonly label: string;
    /** The value the instrument has after open, except on the Vaccine B (see VIRUS_PARAMS): a neutral reset value. */
    readonly default: number;
    readonly min: number;
    readonly max: number;
    readonly unit?: string;
    readonly values?: readonly string[];
}
export interface InstrumentSpec {
    readonly name: InstrumentModel;
    readonly label: string;
    /** A generator: no audio input, a stereo output. */
    readonly inputs: 0;
    readonly outputs: 2;
    readonly params: readonly InstrumentParam[];
    /** 'bundled': the package carries a free firmware the model boots with; 'required': pass the user's own. */
    readonly firmware: 'bundled' | 'required';
}
/** A parameter change on an output frame, as defuss-audio-processors' ParamEvent. */
export interface InstrumentParamEvent {
    readonly frame: number;
    readonly param: string;
    readonly value: number;
    readonly reset?: never;
}
/** Every note off and every sound off (CC 123 and 120) on a frame, as defuss-audio-processors' ResetEvent: on the
 *  instrument's channel, or on all 16 with `channel: 0`. */
export interface InstrumentResetEvent {
    readonly frame: number;
    readonly reset: true;
    readonly param?: never;
    readonly value?: never;
}
export interface MidiInputOptions {
    /** The channel the instrument hears, 1-16 (default 1): each channel message moves onto it, so notes on any channel
     *  play. 0 keeps every message on its own channel. */
    channel?: number;
    /** LA-303: what a note that starts while another sounds does (la303/overlap.ts, default 'retrigger'). */
    overlap?: Overlap;
}
interface OpenOptions extends MidiInputOptions {
    /** Initial values by name. Those not given keep the instrument's own (their defaults, but on the Vaccine B). */
    params?: Readonly<Record<string, number>>;
    /** The user's firmware: required by the Vaccine B, optional on the JL8000 (default: the bundled free image) and the
     *  LA-303 (a 2,048-byte controller image). */
    firmware?: Uint8Array;
    /** Where the engines are, as for VaSynth (default: next to the bundle). */
    assetBase?: URL;
}
export interface InstrumentRenderOptions extends OpenOptions {
    sampleRate: number;
    /** Frames rendered before the tail. */
    frames: number;
    /** Seconds rendered after `frames`, for a release. */
    tail?: number;
    /** Parameter changes and resets: a frame rounds to the nearest one, one before 0 applies at the first frame, and
     *  events on one frame apply in array order, before that frame's MIDI. */
    events?: readonly (InstrumentParamEvent | InstrumentResetEvent)[];
    /** Whole MIDI messages on output frames (Web MIDI's bytes: channel messages, SysEx and real-time bytes). */
    midi?: readonly ScheduledMidi[];
}
export interface InstrumentLiveOptions extends OpenOptions {
    latencyFrames?: number;
    signal?: AbortSignal;
    bootTimeoutMs?: number;
}
export interface LiveInstrument {
    /** The instrument's stereo output; connect it to the graph. */
    readonly node: AudioNode;
    /** The synth underneath, for its whole API (stats, schedule). Set MIDI listeners on `onmidiout` here instead of the
     *  synth's, which values() needs. */
    readonly synth: VaSynth;
    /** Plays one whole MIDI message, as a Web MIDI output's send(): `time` in ms on performance.now()'s clock, omitted or
     *  0 (or in the past) for now. A message the instrument does not take is dropped. */
    receive(data: ArrayLike<number>, time?: number): void;
    /** Sets a parameter, rounded and clamped to its range, now or at `time` (as receive). Throws for an unknown name or a
     *  value that is not finite. */
    set(name: string, value: number, time?: number): void;
    /** Every parameter's value now: read from the instrument (JL8000, Vaccine B; the JL8000 answers a request after
     *  210-360 ms) or as set (LS-101, LA-303, whose open applies every default). */
    values(): Promise<Record<string, number>>;
    /** Called with the MIDI the instrument sends (whole messages). */
    onmidiout: ((bytes: Uint8Array) => void) | undefined;
    /** The first error a delivery met, else the synth's. */
    readonly failure: Error | undefined;
    close(): Promise<void>;
}
export interface Instrument {
    readonly spec: InstrumentSpec;
    /** The MIDI that sets parameter `name` to `value` (rounded, clamped). */
    messages(name: string, value: number): Uint8Array[];
    /** Turns one whole MIDI message from a cable into what the instrument takes (none, one, or several). */
    midiInput(options?: MidiInputOptions): (data: ArrayLike<number>) => Uint8Array[];
    /** Renders through a fresh instrument, [left, right], frames + tail long; works in browsers, Node and Bun. */
    render(options: InstrumentRenderOptions): Promise<Float32Array[]>;
    /** Plays on `context`, as VaSynth.open does (a cross-origin-isolated page). */
    live(context: AudioContext, options?: InstrumentLiveOptions): Promise<LiveInstrument>;
}
export declare const jl8000: Instrument;
export declare const vaccineB: Instrument;
export declare const ls101: Instrument;
export declare const la303: Instrument;
/** Every instrument by model name, the names VaSynth.open takes. */
export declare const INSTRUMENTS: Readonly<Record<InstrumentModel, Instrument>>;
export {};
