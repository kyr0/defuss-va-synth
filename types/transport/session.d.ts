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
    /** Boot a 512 KiB image of `model` that is no supported revision, such as a rebuilt or patched firmware. Off by
     *  default: such an image runs code nobody qualified with this emulator.
     *  VERIFIED: tests/firmware.test.ts boots the LT-8000 image with one padding byte changed only with this flag. */
    allowUnverifiedFirmware?: boolean;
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
    /** MIDI the instrument sent since the last call (whole messages in render order), such as the LT-8000's display
     *  and LED messages (0xF0 0x7D …); empty when there is none. VERIFIED: tests/panel.test.ts reads them offline. */
    takeMidiOut(): Uint8Array;
    stats(): Record<string, number>;
    renderInto(left: Float32Array, right: Float32Array, length?: number): void;
    close(): void;
}
