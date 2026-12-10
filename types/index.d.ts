/** VERIFIED: the firmware release check hashes the dedicated firmware host. Public factories delegate those models to it. */
import { VaSynth as FirmwareLive, OfflineVaSynth as FirmwareOffline } from './firmware-host.js';
import type { LiveOptions as FirmwareLiveOptions, DeviceOptions as FirmwareOptions, SynthModel as FirmwareModel } from './firmware-host.js';
export { identifyFirmware, describeFirmware, FIRMWARE, FREE_JP8000_SHA256 } from './firmware-host.js';
export type { ExecutionMode, TimedMidi, ScheduledMidi } from './firmware-host.js';
export * from './ls101/protocol.js';
type Ls101Options = Pick<FirmwareOptions, 'assetBase' | 'initialEvents' | 'prerollFrames'> & {
    model: 'ls101';
    firmware?: Uint8Array;
    mode?: never;
};
export type SynthModel = FirmwareModel | 'ls101';
export type DeviceOptions = FirmwareOptions | Ls101Options;
export type LiveOptions = DeviceOptions & Pick<FirmwareLiveOptions, 'context' | 'latencyFrames' | 'signal' | 'bootTimeoutMs'>;
export declare class VaSynth extends FirmwareLive {
    static open(options: LiveOptions): Promise<VaSynth>;
    static [Symbol.hasInstance](value: unknown): boolean;
}
export declare class OfflineVaSynth extends FirmwareOffline {
    static open(options: DeviceOptions & {
        sampleRate: number;
    }): Promise<OfflineVaSynth>;
    static [Symbol.hasInstance](value: unknown): boolean;
}
