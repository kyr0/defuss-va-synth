/** VERIFIED: the firmware release check hashes the dedicated firmware host. Public factories delegate those models to it. */
import { VaSynth as FirmwareLive, OfflineVaSynth as FirmwareOffline } from './firmware-host.js';
import type {
  LiveOptions as FirmwareLiveOptions,
  DeviceOptions as FirmwareOptions,
  SynthModel as FirmwareModel,
} from './firmware-host.js';
import { assetURL, validatePreroll } from './transport/session.ts';
import { openLs101Device } from './ls101/device.ts';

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
export type LiveOptions = DeviceOptions &
  Pick<FirmwareLiveOptions, 'context' | 'latencyFrames' | 'signal' | 'bootTimeoutMs'>;

export class VaSynth extends FirmwareLive {
  static override open(options: LiveOptions): Promise<VaSynth> {
    return super.open(options.model === 'ls101' ? { ...options, firmware: new Uint8Array(0) } : options);
  }
  static [Symbol.hasInstance](value: unknown): boolean {
    return value instanceof FirmwareLive;
  }
}
export class OfflineVaSynth extends FirmwareOffline {
  static override async open(options: DeviceOptions & { sampleRate: number }): Promise<OfflineVaSynth> {
    if (options.model !== 'ls101') return super.open(options);
    const rate = options.sampleRate;
    const preroll = validatePreroll(options.prerollFrames ?? 0, rate);
    const synth = new OfflineVaSynth(await openLs101Device(rate, assetURL(options.assetBase), preroll), preroll, rate);
    try {
      if (options.initialEvents) synth.schedule(options.initialEvents);
      return synth;
    } catch (e) {
      synth.close();
      throw e;
    }
  }
  static [Symbol.hasInstance](value: unknown): boolean {
    return value instanceof FirmwareOffline;
  }
}
