import { OfflineVaSynth } from './index.js';
self.onmessage = async ({
  data: { model, firmware, sampleRate, frames, events },
}) => {
  let synth;
  try {
    synth = await OfflineVaSynth.open({
      model,
      firmware,
      sampleRate,
      assetBase: new URL('./', import.meta.url),
      mode: 'jit',
    });
    const left = new Float32Array(frames),
      right = new Float32Array(frames);
    let at = 0;
    for (let start = 0; start < frames; ) {
      const count = Math.min(2048, frames - start),
        end = start + count;
      const begin = at;
      while (at < events.length && events[at].frame < end) at++;
      if (at > begin) synth.schedule(events.slice(begin, at));
      synth.renderInto(
        left.subarray(start, end),
        right.subarray(start, end),
        count,
      );
      start = end;
    }
    self.postMessage({ left, right }, [left.buffer, right.buffer]);
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    synth?.close();
  }
};
