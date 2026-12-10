import { OfflineVaSynth } from '../src/firmware-host.ts';
import { score, songs, type Part } from './score.ts';

type Job = {
  model: 'jp8000' | 'virus-b';
  firmware: Uint8Array;
  /** The image is no listed release (an OSS build): boot it with allowUnverifiedFirmware. */
  allowUnverified: boolean;
  mode: 'jit' | 'desktop-jit';
  assetBase: string;
  sampleRate: number;
  bpm: number;
  velocity: number;
  program: number;
  modulation: number;
  part: Part;
  /** The test phrase's id (score.ts songs). */
  song: string;
  /** Semitones the preset moves the phrase's notes (score.ts Preset). */
  shift: number;
  /** Amp envelope edits for the program, sent after the program change. */
  edits: Uint8Array[];
};
self.onmessage = async ({ data }: MessageEvent<Job>) => {
  let synth: Awaited<ReturnType<typeof OfflineVaSynth.open>> | undefined;
  try {
    const { sampleRate, bpm, velocity } = data;
    synth = await OfflineVaSynth.open({
      model: data.model,
      firmware: data.firmware,
      allowUnverifiedFirmware: data.allowUnverified,
      sampleRate,
      assetBase: new URL(data.assetBase),
      mode: data.mode,
    });
    // VERIFIED (offline probe): one second after a program change the JL8000 still answered a note 96 ms late;
    // from 1.37 s on within 4 ms. The settling time is rendered and dropped, so every module starts on the beat.
    const settle = Math.round(sampleRate * 1.5);
    const start = settle + Math.round(sampleRate * 0.1);
    const song = songs.find((s) => s.id === data.song);
    if (!song) throw new Error(`Unknown test phrase ${data.song}`);
    const pattern = score(sampleRate, bpm, velocity, start, data.part, song, data.shift);
    await synth.schedule([
      { frame: 0, bytes: Uint8Array.of(0xc0, data.program - 1) },
      { frame: 0, bytes: Uint8Array.of(0xb0, 1, data.modulation) },
      ...data.edits.map((bytes, i) => ({ frame: 480 + i * 480, bytes })),
      ...pattern.events,
    ]);
    const length = start - settle + pattern.frames + sampleRate * 2;
    const left = new Float32Array(length),
      right = new Float32Array(length);
    for (let offset = -settle; offset < length; ) {
      const count = Math.min(8192, length - offset, offset < 0 ? -offset : Infinity);
      const chunk = await synth.render(count);
      if (offset >= 0) {
        left.set(chunk.left, offset);
        right.set(chunk.right, offset);
      }
      offset += count;
      if (offset > 0 && Math.floor(offset / 32768) !== Math.floor((offset - count) / 32768))
        self.postMessage({ progress: offset / length });
    }
    // VERIFIED: returns raw PCM; the page mixes the rack's modules and applies the gains once (demo/app.ts wav).
    globalThis.postMessage({ left: left.buffer, right: right.buffer }, { transfer: [left.buffer, right.buffer] });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    await synth?.close();
  }
};
