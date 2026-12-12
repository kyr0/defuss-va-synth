/** VERIFIED: the firmware release check hashes the dedicated firmware host. Public factories delegate those models to it. */
import { VaSynth as FirmwareLive, OfflineVaSynth as FirmwareOffline } from './firmware-host.js';
import type {
  LiveOptions as FirmwareLiveOptions,
  DeviceOptions as FirmwareOptions,
  SynthModel as FirmwareModel,
} from './firmware-host.js';
import { assetURL, validatePreroll } from './transport/session.ts';
import { openLs101Device } from './ls101/device.ts';
import { openLa303Device } from './la303/device.ts';

export { identifyFirmware, describeFirmware, FIRMWARE, FREE_JP8000_SHA256 } from './firmware-host.js';
export type { ExecutionMode, TimedMidi, ScheduledMidi } from './firmware-host.js';
export * from './ls101/protocol.js';
export * from './la303/protocol.js';
export * from './la303/presets.js';
export * from './la303/patterns.js';
type Ls101Options = Pick<FirmwareOptions, 'assetBase' | 'initialEvents' | 'prerollFrames'> & {
  model: 'ls101';
  firmware?: Uint8Array;
  mode?: never;
};
type La303Options = Omit<Ls101Options, 'model'> & { model: 'la303' };
export type SynthModel = FirmwareModel | 'ls101' | 'la303';
export type DeviceOptions = FirmwareOptions | Ls101Options | La303Options;
export type LiveOptions = DeviceOptions &
  Pick<FirmwareLiveOptions, 'context' | 'latencyFrames' | 'signal' | 'bootTimeoutMs'>;

export class VaSynth extends FirmwareLive {
  static override open(options: LiveOptions): Promise<VaSynth> {
    if (options.model === 'la303') {
      if (options.firmware !== undefined && (!(options.firmware instanceof Uint8Array) || options.firmware.length !== 2048))
        return Promise.reject(new RangeError('LA-303 controller images must contain exactly 2048 bytes'));
      return super.open({ ...options, firmware: options.firmware ?? new Uint8Array() });
    }
    return super.open(options.model === 'ls101' ? { ...options, firmware: new Uint8Array(0) } : options);
  }
  static [Symbol.hasInstance](value: unknown): boolean {
    return value instanceof FirmwareLive;
  }
}
export class OfflineVaSynth extends FirmwareOffline {
  static override async open(options: DeviceOptions & { sampleRate: number }): Promise<OfflineVaSynth> {
    if (options.model !== 'ls101' && options.model !== 'la303') return super.open(options);
    const rate = options.sampleRate;
    const preroll = validatePreroll(options.prerollFrames ?? 0, rate);
    const assets = assetURL(options.assetBase);
    const device = options.model === 'la303' ? await openLa303Device(rate, assets, options.firmware) : await openLs101Device(rate, assets, preroll);
    const synth = new OfflineVaSynth(device, preroll, rate);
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
