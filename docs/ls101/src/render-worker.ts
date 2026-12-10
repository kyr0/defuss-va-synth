/** Renders a recorded take to a WAV file off the page's thread (take.ts) and reports progress. Why a worker: the
 *  render replays the session from its start (README.md), which takes seconds and would stall the page and its live
 *  audio. VERIFIED: browser_check.py renders a take and a bare take with the public asset directory. */
import { renderRecording } from './take.ts';
import type { Take } from './state.ts';
self.onmessage = async ({
  data,
}: MessageEvent<{ take: Take; sampleRate: number; tail: number; assetBase: string }>) => {
  try {
    const wav = await renderRecording(data.take, data.sampleRate, data.tail, new URL(data.assetBase), (progress) =>
      self.postMessage({ progress }),
    );
    self.postMessage({ wav }, { transfer: [wav] });
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) });
  }
};
