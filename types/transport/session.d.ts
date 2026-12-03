import { FrameQueue, type ScheduledMidi } from './events.ts';
import type { openDevice } from '../device.ts';
export type RenderDevice = Awaited<ReturnType<typeof openDevice>>;
export type SynthModel = 'jp8000' | 'virus-b' | 'nord2x';
export type { Execution as ExecutionMode } from '../device.ts';
import type { Execution as ExecutionMode } from '../device.ts';
export interface DeviceOptions {
    model: SynthModel;
    firmware: Uint8Array;
    assetBase?: URL;
    mode?: ExecutionMode;
    initialEvents?: readonly ScheduledMidi[];
    /** Guest frames at the output rate discarded before the musical frame-zero epoch. */
    prerollFrames?: number;
}
export declare function assetURL(value?: URL): URL;
export declare function validatePreroll(frames: number, rate: number): number;
/** Shared by live and offline render. All times are output frames since device creation. */
export declare class Session {
    private device;
    private prerollFrames;
    frame: number;
    readonly queue: FrameQueue;
    private stream;
    private closed;
    private prerollMs;
    constructor(device: RenderDevice, prerollFrames?: number);
    private requireOpen;
    schedule(events: readonly ScheduledMidi[]): void;
    send(bytes: Uint8Array): void;
    clear(): void;
    stats(): Record<string, number>;
    renderInto(left: Float32Array, right: Float32Array, length?: number): void;
    close(): void;
}
