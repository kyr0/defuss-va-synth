import { OfflineVaSynth } from '../../../src/index.ts';
import { wav } from '../../../demo/score.ts';
import { renderPlan, renderTake, type RenderJob } from './takes.ts';

/**
 * Renders a recorded take offline, faster than real time and without dropouts: a fresh instrument boots the same
 * firmware and plays the take from its starting single (takes.ts). Offline rather than capturing the live output: no
 * dropouts, any sample rate. VERIFIED: takes.test.ts renders a take with the real engine; browser_check.py renders
 * one in the page to a non-silent WAV.
 */
self.onmessage = async ({ data }: MessageEvent<RenderJob>) => {
  let synth: OfflineVaSynth | undefined;
  try {
    const { sampleRate } = data;
    synth = await OfflineVaSynth.open({
      model: 'virus-b', firmware: data.firmware, allowUnverifiedFirmware: !data.verified, sampleRate,
      assetBase: new URL(data.assetBase), prerollFrames: renderPlan(data.take, sampleRate, data.tail).boot,
    });
    const { left, right } = renderTake(synth, data.take, sampleRate, data.tail, (progress) => self.postMessage({ progress }));
    const file = wav(left, right, sampleRate, 1);
    self.postMessage({ wav: file }, { transfer: [file] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  } finally { synth?.close(); }
};
