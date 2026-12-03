import { AudioPipe, CTRL, type PipeStorage } from './pipe.ts';

declare const currentFrame: number;
declare const AudioWorkletProcessor: { new(): { readonly port: MessagePort } };
declare function registerProcessor(name: string, processor: typeof VaOutput): void;
export class VaOutput extends AudioWorkletProcessor {
  private readonly pipe: AudioPipe;
  private outputFrame = 0;
  private musicalFrame = 0;
  constructor(options: {processorOptions: PipeStorage}) { super(); this.pipe = new AudioPipe(options.processorOptions); }
  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const state = Atomics.load(this.pipe.control,CTRL.active);
    if (state < 0) return false;
    const stereo = outputs[0];
    if (state === 0 || !stereo || !stereo[0] || !stereo[1]) return true;
    const clock=globalThis.performance;
    const started=clock?.now();
    const frames = stereo[0].length;
    const count = this.pipe.read(stereo[0],stereo[1]);
    if (count < frames) {
      Atomics.add(this.pipe.control,CTRL.underruns,1);
      Atomics.add(this.pipe.control,CTRL.missingFrames,frames-count);
    }
    this.outputFrame += frames;
    this.musicalFrame += count;
    this.pipe.publishPlayback(this.outputFrame,currentFrame+frames-this.musicalFrame);
    this.pipe.wake();
    if (clock && started!==undefined) this.pipe.recordMicros('worklet',(clock.now()-started)*1000);
    return true;
  }
}
registerProcessor('defuss-va-output-v1',VaOutput);
