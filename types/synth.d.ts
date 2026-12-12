/** The four models behind one pair of classes. VERIFIED: the firmware release check hashes the dedicated firmware host;
 * these subclasses delegate the firmware models to it and open the LS-101 and LA-303 themselves. */
import { VaSynth as FirmwareLive, OfflineVaSynth as FirmwareOffline } from './firmware-host.js';
import type { LiveOptions as FirmwareLiveOptions, DeviceOptions as FirmwareOptions, SynthModel as FirmwareModel } from './firmware-host.js';
type Ls101Options = Pick<FirmwareOptions, 'assetBase' | 'initialEvents' | 'prerollFrames'> & {
    model: 'ls101';
    firmware?: Uint8Array;
    mode?: never;
};
type La303Options = Omit<Ls101Options, 'model'> & {
    model: 'la303';
};
export type SynthModel = FirmwareModel | 'ls101' | 'la303';
export type DeviceOptions = FirmwareOptions | Ls101Options | La303Options;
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
export {};
