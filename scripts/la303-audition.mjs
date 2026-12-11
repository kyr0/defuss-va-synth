/** Render the factory patterns through the packaged instrument and its own sequencer.
 * From the repository root after make build: bun scripts/la303-audition.mjs
 * --all includes every preset; --preset accepts one exact name. The default is two
 * pattern cycles of the first preset in each genre, in factory-bank order. */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { LA303_PRESETS, OfflineVaSynth, la303Command, la303Patch, la303Pattern } from 'defuss-va-synth';
import { wav } from '../demo/score.ts';

const { values } = parseArgs({
  options: {
    all: { type: 'boolean' }, preset: { type: 'string' }, loops: { type: 'string', default: '2' },
    output: { type: 'string' },
  },
});
if (values.all && values.preset !== undefined) throw new RangeError('Choose --all or --preset');
const loops = Number(values.loops);
if (!Number.isInteger(loops) || loops < 1 || loops > 16) throw new RangeError('--loops accepts 1 through 16');

const genres = new Set();
const selected = LA303_PRESETS.filter(p => {
  if (values.all) return true;
  if (values.preset !== undefined) return p.name === values.preset;
  if (genres.has(p.genre)) return false;
  genres.add(p.genre);
  return true;
});
if (!selected.length) throw new Error('Unknown preset: ' + values.preset);

const rate = 48000;
const gap = Math.round(0.18 * rate);
const tail = Math.round(0.20 * rate);
const fadeIn = Math.round(0.002 * rate);
const fadeOut = Math.round(0.012 * rate);
const clips = [];
let length = 0, peak = 0;

for (const preset of selected) {
  const synth = await OfflineVaSynth.open({ model: 'la303', sampleRate: rate });
  try {
    synth.send(la303Command('mode', 2));
    synth.send(la303Command('track', 0));
    synth.send(la303Command('sync', 0));
    synth.send(la303Command('tempo', preset.bpm));
    for (const packet of la303Patch(preset.patch)) synth.send(packet);
    synth.send(la303Pattern(0, 0, 0, preset.steps, preset.triplet));
    // Let the idle controller finish scanning panel and battery RAM before RUN rises.
    synth.render(Math.round(0.25 * rate));
    synth.send(la303Command('run', 1));
    const stepsPerBeat = preset.triplet ? 3 : 4;
    const duration = Math.round(rate * 60 / preset.bpm * preset.steps.length * loops / stepsPerBeat);
    // The board's RUN monostable delays the first 24-PPQN edge by about 10 ms.
    const sounding = synth.render(duration + Math.round(0.01 * rate)).left;
    synth.send(la303Command('run', 0));
    const samples = new Float32Array(sounding.length + tail);
    samples.set(sounding);
    samples.set(synth.render(tail).left, sounding.length);
    let clipPeak = 0;
    for (let i = 0; i < samples.length; ++i) {
      samples[i] *= Math.min(1, i / fadeIn, (samples.length - i - 1) / fadeOut);
      clipPeak = Math.max(clipPeak, Math.abs(samples[i]));
    }
    if (!Number.isFinite(clipPeak) || clipPeak < 0.001) throw new Error('Invalid or silent render: ' + preset.name);
    peak = Math.max(peak, clipPeak);
    if (clips.length) length += gap;
    console.log(`${new Date().toISOString()} info rendered at=${(length / rate).toFixed(3)}s genre=${preset.genre} preset=${JSON.stringify(preset.name)} bpm=${preset.bpm} peak=${clipPeak.toFixed(5)}`);
    clips.push(samples);
    length += samples.length;
  } finally { synth.close(); }
}

const sequence = new Float32Array(length);
let position = 0;
for (const clip of clips) {
  sequence.set(clip, position);
  position += clip.length + gap;
}
// One common gain preserves the factory patches' relative output levels.
const file = Buffer.from(wav(sequence, sequence, rate, 0.90 / peak));
const id = createHash('sha256').update(file).digest('hex').slice(0, 10);
const path = values.output ?? `output/defuss-la303-factory-${id}.wav`;
await mkdir(dirname(path), { recursive: true });
await writeFile(path, file);
console.log(`${new Date().toISOString()} info wrote path=${JSON.stringify(path)} hz=${rate} frames=${length} sha256_prefix=${id}`);
