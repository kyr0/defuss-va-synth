import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { OfflineVaSynth } from '../src/transport/offline.ts';

// The supported flash images, unpacked by `make firmware` into the gitignored input/. Each control score is
// rendered through the public offline API and compared with the digest the native x86-64 build produced for the
// same score (tests/oracle/*-wasm-controls.json). Without an image its tests are skipped.
const root = new URL('../', import.meta.url);
const oracle = new URL('tests/oracle/', root);
const assetBase = new URL('engines/', root);
const traces = (model: string) => ({ score: model, repeat: model, mute: 'silence', held: `${model}-held`, cutoff: `${model}-cutoff` });

function events(trace: string) {
  return readFileSync(new URL(`${trace}.tsv`, oracle), 'utf8').trim().split('\n').filter(Boolean).map(row => {
    const [frame, ...bytes] = row.trim().split(/\s+/).map(Number);
    return { frame: frame!, bytes: Uint8Array.from(bytes) };
  });
}

async function render(model: 'jp8000' | 'virus-b', mode: 'jit' | 'desktop-jit', firmware: Uint8Array, trace: string, sampleRate: number, frames: number) {
  const synth = await OfflineVaSynth.open({ model, firmware, sampleRate, mode, assetBase, initialEvents: events(trace) });
  const pcm = new Float32Array(frames * 2);
  try {
    // The native receipts were rendered in 128-frame calls; keep the same partition.
    for (let frame = 0; frame < frames; frame += 128) {
      const { left, right } = synth.render(Math.min(128, frames - frame));
      for (let i = 0; i < left.length; i++) { pcm[2 * (frame + i)] = left[i]!; pcm[2 * (frame + i) + 1] = right[i]!; }
    }
    return { sha256: createHash('sha256').update(new Uint8Array(pcm.buffer)).digest('hex'), stats: synth.stats() };
  } finally { synth.close(); }
}

for (const [model, mode, receipt] of [['virus-b', 'jit', 'virus-b'], ['jp8000', 'jit', 'jp8000'], ['jp8000', 'desktop-jit', 'jp8000-desktop']] as const) {
  const rom = new URL(`input/${model}.bin`, root);
  test.skipIf(!existsSync(rom))(`${model} ${mode} renders every control score bit-exactly against the native build`, async () => {
    const firmware = new Uint8Array(readFileSync(rom));
    const controls = JSON.parse(readFileSync(new URL(`${receipt}-wasm-controls.json`, oracle), 'utf8'));
    expect(controls.mode).toBe(mode);
    for (const [control, trace] of Object.entries(traces(model))) {
      const { sha256, stats } = await render(model, mode, firmware, trace, controls.sampleRate, controls.frames);
      expect(`${control} ${sha256}`).toBe(`${control} ${controls.controls[control].nativeSha256}`);
      // The compiled paths must have run, not only the interpreters.
      if (model === 'virus-b') expect(stats.jitRegionInstructions).toBeGreaterThan(0);
      else expect(stats.jitCompiledFrames).toBeGreaterThan(0);
    }
  }, 300_000);
}
