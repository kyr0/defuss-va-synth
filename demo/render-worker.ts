import { OfflineVaSynth } from '../src/index.ts';
import { score } from './score.ts';

type Job = {
  model: 'jp8000' | 'virus-b';
  firmware: Uint8Array;
  mode: 'jit' | 'desktop-jit';
  assetBase: string;
  sampleRate: number;
  bpm: number;
  velocity: number;
  program: number;
  modulation: number;
};
self.onmessage = async ({ data }: MessageEvent<Job>) => {
  let synth: Awaited<ReturnType<typeof OfflineVaSynth.open>> | undefined;
  try {
    const { sampleRate, bpm, velocity } = data;
    synth = await OfflineVaSynth.open({
      model: data.model,
      firmware: data.firmware,
      sampleRate,
      assetBase: new URL(data.assetBase),
      mode: data.mode,
    });
    const start = Math.round(sampleRate * 0.1);
    const pattern = score(sampleRate, bpm, velocity, start);
    await synth.schedule([
      { frame: 0, bytes: Uint8Array.of(0xc0, data.program - 1) },
      { frame: 0, bytes: Uint8Array.of(0xb0, 1, data.modulation) },
      ...pattern.events,
    ]);
    const length = start + pattern.frames + sampleRate * 2;
    const left = new Float32Array(length),
      right = new Float32Array(length);
    for (let offset = 0; offset < length; ) {
      const count = Math.min(8192, length - offset);
      const chunk = await synth.render(count);
      left.set(chunk.left, offset);
      right.set(chunk.right, offset);
      offset += count;
      if (offset === count || offset % 32768 === 0)
        self.postMessage({ progress: offset / length });
    }
    // VERIFIED: returns raw PCM; the page mixes the rack's modules and applies the master gain once (demo/app.ts wav).
    globalThis.postMessage({ left: left.buffer, right: right.buffer }, { transfer: [left.buffer, right.buffer] });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    await synth?.close();
  }
};
