/**
 * Offline WAV rendering in a worker, through the public OfflineVaSynth and the selected firmware, so a render never
 * competes with the live AudioWorklet. VERIFIED: browser_check.py renders two bars at 48 kHz and checks the WAV length.
 */
import { OfflineVaSynth, la303Patch, la303Pattern, la303Command } from '../../../src/index.ts';
import { wav } from '../../../demo/score.ts';
import type { Sound } from './state.ts';

export type RenderJob = {sound: Sound; bars: number; rate: number; assetBase: string; firmware?: Uint8Array};
self.onmessage = async ({ data }: MessageEvent<RenderJob>) => {
  let synth: OfflineVaSynth | undefined;
  try {
    const {sound, rate, bars, assetBase, firmware} = data;
    if (![44100, 48000].includes(rate) || ![1, 2, 4, 8].includes(bars)) throw new Error('Invalid render settings.');
    synth = await OfflineVaSynth.open({model:'la303', sampleRate:rate, assetBase:new URL(assetBase), firmware});
    for (const message of la303Patch(sound.patch)) synth.send(message);
    synth.send(la303Command('tempo', sound.bpm));
    synth.send(la303Command('track', 0));
    synth.send(la303Command('mode', 2));
    synth.send(la303Pattern(0, 0, 0, sound.steps, sound.triplet));
    synth.render(Math.ceil(rate / 10));
    synth.send(la303Command('run', 1));
    const frames = Math.round(bars * 4 * 60 / sound.bpm * rate);
    const total = frames + Math.round(.35 * rate);
    const left = new Float32Array(total), right = new Float32Array(total);
    synth.schedule([{frame:synth.frame + frames, bytes:la303Command('run', 0)}]);
    for (let at = 0; at < total; at += 8192) {
      const end = Math.min(total, at + 8192);
      synth.renderInto(left.subarray(at, end), right.subarray(at, end));
      self.postMessage({progress:Math.round(100 * end / total)});
    }
    const pcm = wav(left, right, rate, 1);
    self.postMessage({wav:pcm}, {transfer:[pcm]});
  } catch (e) { self.postMessage({error:e instanceof Error ? e.message : String(e)}); }
  finally { synth?.close(); }
};
