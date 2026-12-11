import { allocatePipe } from './pipe.ts';
import { type DeviceOptions } from './session.ts';
import { type ScheduledMidi, type TimedMidi } from './events.ts';
type WiredAnalog = Pick<DeviceOptions, 'firmware' | 'assetBase' | 'initialEvents' | 'prerollFrames'> & {
    model: 'ls101' | 'la303';
    mode?: never;
    allowUnverifiedFirmware?: never;
};
export type LiveOptions = (DeviceOptions | WiredAnalog) & {
    context: AudioContext;
    /** Output frames of producer lookahead. Higher values tolerate longer scheduling pauses. */
    latencyFrames?: number;
    /** Cancel local firmware loading and terminate its dedicated worker. */
    signal?: AbortSignal;
    bootTimeoutMs?: number;
};
export declare class VaSynth {
    private ctx;
    readonly output: AudioWorkletNode;
    private pipe;
    private worker;
    private nextId;
    private requests;
    private telemetry;
    private error;
    private closing;
    private finished;
    private midiListener;
    private early;
    private earlyBytes;
    /** Called with the MIDI the instrument sends (whole messages, in order), about one render block ahead of the audio.
     *  What it sent before a listener was set, such as during open()'s preroll, is kept (the newest 1 MiB) and delivered
     *  when one is. VERIFIED: docs/jl8000/browser_check.py reads the display a 4 s preroll's boot left. */
    get onmidiout(): ((bytes: Uint8Array) => void) | undefined;
    set onmidiout(listener: ((bytes: Uint8Array) => void) | undefined);
    private midiOut;
    protected constructor(ctx: AudioContext, base: URL, storage: ReturnType<typeof allocatePipe>);
    static open(options: LiveOptions): Promise<VaSynth>;
    private post;
    private fail;
    schedule(events: readonly ScheduledMidi[]): Promise<void>;
    /**
     * Absolute AudioContext seconds. Snapshot the clock at submission; a later underrun delays
     * already queued notes. Before the first active quantum the current context time is the epoch.
     * Already rendered targets deliver on the first unrendered frame and count as late.
     */
    scheduleTimed(events: readonly TimedMidi[]): Promise<void>;
    send(bytes: Uint8Array): Promise<void>;
    clear(): Promise<void>;
    get failure(): Error | undefined;
    stats(): Record<string, number>;
    close(): Promise<void>;
}
export {};
