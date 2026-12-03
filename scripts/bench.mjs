/** Time the qualification score offline and check the PCM digest against the native receipt.
 * VERIFIED: the digest check makes every timing a bit-exact render (evidence/offline-speed-m5.json). */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { OfflineVaSynth } from '../dist/index.js';

const receipts = {
  'jp8000:jit': 'jp-native-interp-parity', 'jp8000:interpreter': 'jp-native-interp-parity',
  'jp8000:desktop-jit': 'jp-native-desktop-parity', 'virus-b:jit': 'virus-native-jit-parity',
  'virus-b:interpreter': 'virus-native-jit-parity',
};
const [model, romPath, mode = 'jit', runsArg = '3', jsonPath] = process.argv.slice(2);
const runs = Number(runsArg);
if (!receipts[`${model}:${mode}`] || !romPath || !Number.isSafeInteger(runs) || runs < 1)
  throw Error('Usage: bench.mjs jp8000|virus-b ROM [jit|desktop-jit|interpreter] [RUNS] [REPORT.json]');
const root = new URL('../', import.meta.url);
const receipt = JSON.parse(await readFile(new URL(`evidence/${receipts[`${model}:${mode}`]}.json`, root), 'utf8'));
const trace = await readFile(new URL(`tests/oracle/${model}.tsv`, root), 'utf8');
const events = trace.trim().split('\n').map(line => {
  const [frame, ...data] = line.trim().split(/\s+/).map(Number);
  return { frame, bytes: Uint8Array.from(data) };
});
const firmware = await readFile(romPath);
const { frames, rate } = receipt;
const seconds = frames / rate;
const samples = [];
let digest, stats;
for (let run = 0; run < runs; run++) {
  const pcm = new Float32Array(frames * 2);
  const t0 = performance.now();
  const synth = await OfflineVaSynth.open({ model, firmware, sampleRate: rate, mode, initialEvents: events });
  const t1 = performance.now();
  try {
    // The receipts were rendered in 128-frame calls; keep the same partition.
    for (let offset = 0; offset < frames; offset += 128) {
      const { left, right } = synth.render(Math.min(128, frames - offset));
      for (let i = 0; i < left.length; i++) { pcm[(offset + i) * 2] = left[i]; pcm[(offset + i) * 2 + 1] = right[i]; }
    }
    stats = synth.stats();
  } finally { synth.close(); }
  const renderMs = performance.now() - t1;
  digest = createHash('sha256').update(new Uint8Array(pcm.buffer)).digest('hex');
  assert.equal(digest, receipt.nativeSha256, `${model} ${mode} PCM differs from the native reference`);
  samples.push({ bootMs: t1 - t0, renderMs, realtimeMultiple: seconds * 1000 / renderMs });
}
const best = samples.reduce((a, b) => (b.renderMs < a.renderMs ? b : a));
const sorted = samples.map(s => s.renderMs).sort((a, b) => a - b);
const report = {
  model, mode, node: process.version, frames, rate, bitExact: true, renderedSha256: digest,
  runs, bestRenderMs: best.renderMs, medianRenderMs: sorted[Math.floor(runs / 2)],
  bestRealtimeMultiple: best.realtimeMultiple, bootMs: best.bootMs, stats,
};
if (jsonPath) await writeFile(jsonPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ model, mode, bitExact: true, bestRenderMs: Math.round(best.renderMs),
  medianRenderMs: Math.round(report.medianRenderMs), realtime: +best.realtimeMultiple.toFixed(2), bootMs: Math.round(best.bootMs) }));
