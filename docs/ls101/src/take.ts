import { OfflineVaSynth } from '../../../src/index.ts';
import { ls101Command } from '../../../src/ls101/protocol.ts';
import { wav } from '../../../demo/score.ts';
import type { Take } from './state.ts';

/** VERIFIED: tests/ls101/dsp.test.ts compares same-rate mid-note replay PCM. Replaying the prefix restores oscillator,
 * noise, filter, held keys and transport state, even when the take began in the middle of a sequence. */
export async function renderRecording(
  take: Take,
  rate: number,
  tail: number,
  assets: URL,
  progress: (x: number) => void,
): Promise<ArrayBuffer> {
  const at = (f: number) => Math.round((f * rate) / take.rate);
  const start = at(take.start),
    end = at(take.end),
    length = end - start + Math.round(tail * rate);
  if (!Number.isSafeInteger(length) || length < 1 || length > 0x0fffffff)
    throw new RangeError('Recording is too long for a WAV');
  const synth = await OfflineVaSynth.open({ model: 'ls101', sampleRate: rate, assetBase: assets });
  const left = new Float32Array(length),
    right = new Float32Array(length);
  const scratchL = new Float32Array(4096),
    scratchR = new Float32Array(4096);
  let index = 0,
    released = false,
    blocks = 0;
  try {
    while (synth.frame < start + length) {
      const frame = synth.frame;
      while (index < take.events.length && at(take.events[index][0]) <= frame)
        synth.send(Uint8Array.from(take.events[index++][1]));
      if (frame >= end && !released) {
        // Release sustained keys and stop clocked sources while letting the programmed release ring out.
        synth.send(ls101Command('releaseAll'));
        released = true;
      }
      const next = index < take.events.length ? at(take.events[index][0]) : Infinity;
      const n = Math.min(
        4096,
        next - frame,
        frame < start ? start - frame : Infinity,
        frame < end ? end - frame : Infinity,
        start + length - frame,
      );
      synth.renderInto(scratchL, scratchR, n);
      if (frame >= start) {
        left.set(scratchL.subarray(0, n), frame - start);
        right.set(scratchR.subarray(0, n), frame - start);
      }
      if ((++blocks & 127) === 0) progress(synth.frame / (start + length));
    }
    return wav(left, right, rate, 1);
  } finally {
    synth.close();
  }
}
