import { openDevice } from '../device.ts';
import { Session, assetURL, validatePreroll, type DeviceOptions } from './session.ts';
import { secondsToFrames, type TimedMidi } from './events.ts';
import type { RenderDevice } from './session.ts';
export class OfflineVaSynth extends Session {
  protected constructor(device: RenderDevice, preroll: number, private readonly sampleRate: number) {
    super(device, preroll);
  }
  /** Seconds since musical frame zero, after any explicit preroll. */
  scheduleTimed(events: readonly TimedMidi[]): void { this.schedule(secondsToFrames(events, this.sampleRate)); }
  static async open(options: DeviceOptions & {sampleRate:number}): Promise<OfflineVaSynth> {
    const {model,firmware,sampleRate,mode} = options;
    if (!Number.isSafeInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000) throw new RangeError('Unsupported output rate');
    const preroll = validatePreroll(options.prerollFrames ?? 0,sampleRate);
    const synth = new OfflineVaSynth(await openDevice(model,firmware,sampleRate,assetURL(options.assetBase),mode,false,options.allowUnverifiedFirmware===true),preroll,sampleRate);
    try { if (options.initialEvents) synth.schedule(options.initialEvents); return synth; }
    catch (error) { synth.close(); throw error; }
  }
  render(frames: number): {left: Float32Array; right: Float32Array} {
    if (!Number.isSafeInteger(frames) || frames < 0 || frames > 0x3fffffff) throw new RangeError('Invalid frame count');
    const left = new Float32Array(frames), right = new Float32Array(frames);
    this.renderInto(left,right);
    return {left,right};
  }
}
