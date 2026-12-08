import { FrameQueue, MidiStream, type ScheduledMidi } from './events.ts';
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
export function assetURL(value?: URL): URL {
  const base = new URL(value?.href ?? './',import.meta.url);
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  return base;
}
export function validatePreroll(frames:number,rate:number):number {
  if (!Number.isSafeInteger(frames) || frames<0 || frames>rate*30) throw new RangeError('prerollFrames must be between zero and thirty seconds at the output sample rate');
  return frames;
}

/** Shared by live and offline render. All times are output frames since device creation. */
export class Session {
  frame = 0;
  readonly queue = new FrameQueue();
  private stream = new MidiStream();
  private closed = false;
  private prerollMs=0;
  constructor(private device: RenderDevice, private prerollFrames = 0) {
    if (!prerollFrames) return;
    const begin=performance.now(), left=new Float32Array(128),right=new Float32Array(128);
    try {
      for(let offset=0;offset<prerollFrames;offset+=128) device.render(left,right,0,Math.min(128,prerollFrames-offset));
      this.prerollMs=performance.now()-begin;
    } catch(error) { device.close(); throw error; }
  }
  private requireOpen(): void { if (this.closed) throw new Error('Synth is closed'); }
  schedule(events: readonly ScheduledMidi[]): void { this.requireOpen(); this.queue.schedule(events); }
  send(bytes: Uint8Array): void { this.requireOpen(); this.stream.push(bytes, this.frame, this.queue); }
  clear(): void { this.requireOpen(); this.queue.clear(); this.stream.reset(); }
  /** MIDI the instrument sent since the last call (whole messages in render order), such as the LT-8000's display
   *  and LED messages (0xF0 0x7D …); empty when there is none. VERIFIED: tests/panel.test.ts reads them offline. */
  takeMidiOut(): Uint8Array { this.requireOpen(); return this.device.takeMidiOut(); }
  stats(): Record<string,number> {
    this.requireOpen();
    return {...this.device.stats(), prerollFrames:this.prerollFrames, prerollMs:this.prerollMs, frame: this.frame, queuedEvents: this.queue.size, lateEvents: this.queue.lateEvents, droppedBatches: this.queue.droppedBatches};
  }
  renderInto(left: Float32Array, right: Float32Array, length = left.length): void {
    this.requireOpen();
    if (!Number.isSafeInteger(length) || length < 0 || left.length < length || right.length < length || !Number.isSafeInteger(this.frame + length)) throw new RangeError('Invalid stereo render range');
    let offset = 0;
    while (offset < length) {
      let due: Uint8Array | undefined;
      while ((due = this.queue.takeDue(this.frame))) this.device.midi(due);
      const count = Math.min(length - offset, this.queue.nextFrame - this.frame, 128);
      this.device.render(left, right, offset, count);
      this.frame += count;
      offset += count;
    }
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.queue.clear(); this.stream.reset();
    this.device.close();
  }
}
