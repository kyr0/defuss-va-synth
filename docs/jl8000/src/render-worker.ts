import { OfflineVaSynth } from '../../../src/index.ts';
import { wav } from '../../../demo/score.ts';
import { button, decode, lit, messages, performanceDt1, remoteChannel } from '../../../src/jl8000/protocol.ts';
import { renderPlan, type RenderJob } from './takes.ts';

/**
 * Renders a recorded take offline, faster than real time and without dropouts: a fresh JL8000 boots the same
 * firmware, gets the take's starting performance and mode, then hears every recorded message at its time. Offline
 * rather than capturing the live output: no dropouts, any sample rate. VERIFIED: browser_check.py renders a recorded
 * take to a non-silent 44.1 kHz WAV.
 */
self.onmessage = async ({ data }: MessageEvent<RenderJob>) => {
  let synth: OfflineVaSynth | undefined;
  try {
    const { sampleRate } = data, plan = renderPlan(data.take, sampleRate, data.tail);
    synth = await OfflineVaSynth.open({
      model: 'jp8000', firmware: data.firmware, allowUnverifiedFirmware: !data.verified, sampleRate,
      assetBase: new URL(data.assetBase), prerollFrames: plan.boot,
    });
    synth.send(remoteChannel());
    for (const m of performanceDt1(data.take.performance)) synth.send(m);
    synth.render(plan.settle);
    // The performance data does not hold PERFORM or PATCH mode; press PERFORM/PATCH if the LED disagrees.
    let latches: number[] | undefined;
    for (const m of messages(synth.takeMidiOut())) { const out = decode(m); if (out?.kind === 'leds') latches = out.latches; }
    if (latches && lit(latches, 42) !== data.take.perform) {
      synth.send(button(72, true)); synth.render(Math.round(sampleRate * 0.1)); synth.send(button(72, false));
    }
    // Session frames count from the end of the boot; the take starts at plan.lead.
    synth.schedule(data.take.events.map(([seconds, bytes]) => ({ frame: plan.lead + Math.round(seconds * sampleRate), bytes: Uint8Array.from(bytes) })));
    while (synth.frame < plan.lead) synth.render(Math.min(16384, plan.lead - synth.frame));
    const left = new Float32Array(plan.frames), right = new Float32Array(plan.frames);
    for (let at = 0; at < plan.frames; ) {
      const chunk = synth.render(Math.min(16384, plan.frames - at));
      left.set(chunk.left, at); right.set(chunk.right, at);
      at += chunk.left.length;
      self.postMessage({ progress: at / plan.frames });
    }
    const file = wav(left, right, sampleRate, 1);
    self.postMessage({ wav: file }, { transfer: [file] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  } finally { synth?.close(); }
};
