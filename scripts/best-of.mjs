// Writes demo/best-of.json: the best-of takes of the free LT-8000 firmware (scripts/best-of-takes.py) with the gain
// that brings each take's peak to -6 dBFS, the level of the best-of recordings, so the demo plays them evenly.
// Usage: node scripts/best-of.mjs   (after make build; JP8000_OSS names the jp8000-firmware-oss checkout)
// Each take is measured as the demo plays it (demo/app.ts playBestOf): booted for 3.5 s, then All Sound Off,
// Reset All Controllers and All Notes Off on every channel, 0.5 s of silence, the take's events. Why MIDI and a
// gain rather than the recordings: the image is bundled anyway. VERIFIED: the JSON is 124 KB, the MP3s are 17 MB.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const { OfflineVaSynth, FREE_JP8000_SHA256 } = await import(new URL('dist/index.js', root).href);
const image = new Uint8Array(readFileSync(new URL('firmware/jp8000-free.bin', root)));
const sha256 = createHash('sha256').update(image).digest('hex');
if (sha256 !== FREE_JP8000_SHA256) throw new Error(`firmware/jp8000-free.bin is ${sha256.slice(0, 12)}, not the listed free image`);
const takes = JSON.parse(execFileSync('python3', [new URL('scripts/best-of-takes.py', root).pathname], { encoding: 'utf8', maxBuffer: 1 << 26 }));

const RATE = 44100, BOOT = 3.5, GAP = 0.5, PEAK_DB = -6;
const reset = Array.from({ length: 16 }, (_, c) => [[0xb0 | c, 120, 0], [0xb0 | c, 121, 0], [0xb0 | c, 123, 0]]).flat();
async function peak(take) {
  const at = (seconds) => Math.round(seconds * RATE);
  const events = [...reset.map((bytes) => ({ frame: at(BOOT), bytes: Uint8Array.from(bytes) })),
    ...take.events.map(([t, ...bytes]) => ({ frame: at(BOOT + GAP + t), bytes: Uint8Array.from(bytes) }))];
  const synth = await OfflineVaSynth.open({ model: 'jp8000', firmware: image.slice(), sampleRate: RATE, assetBase: new URL('engines/', root), initialEvents: events });
  try {
    let max = 0;
    const end = at(BOOT + GAP + take.seconds);
    for (let frame = 0; frame < end; frame += 4096) {
      const { left, right } = synth.render(Math.min(4096, end - frame));
      if (frame + 4096 > at(BOOT + GAP)) for (let i = 0; i < left.length; i++) max = Math.max(max, Math.abs(left[i]), Math.abs(right[i]));
    }
    return max;
  } finally { synth.close(); }
}
for (const take of [...takes.patterns, ...takes.songs]) {
  const p = await peak(take);
  if (!(p > 1e-4)) throw new Error(`take ${take.id} is silent (peak ${p})`);
  take.gainDb = Math.round((PEAK_DB - 20 * Math.log10(p)) * 10) / 10;
  console.log(`${new Date().toISOString()} info measured take=${take.id} peak_dbfs=${(20 * Math.log10(p)).toFixed(1)} gain_db=${take.gainDb}`);
}
writeFileSync(new URL('demo/best-of.json', root), JSON.stringify({ firmwareSha256: sha256, ...takes }));
console.log(`${new Date().toISOString()} info wrote demo/best-of.json patterns=${takes.patterns.length} songs=${takes.songs.length}`);
