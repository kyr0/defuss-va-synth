// SPDX-License-Identifier: GPL-3.0-only
// Capture two complete cycles through the same public device, changing only the ROM.
import { readFileSync, writeFileSync } from 'node:fs';
import { endianness } from 'node:os';
import { join } from 'node:path';
import { LA303_PRESETS, OfflineVaSynth, la303Command, la303Patch, la303Pattern } from 'defuss-va-synth';

const [originalFile, directory] = process.argv.slice(2);
const original = readFileSync(originalFile);
const sampleRate = 48000;
const hop = 32;
const loops = 2;
const pinNames = ['dac', 'boardGate', 'boardAccent', 'boardSlide', 'strobes'];
const assetBase = new URL('../../../engines/', import.meta.url);

async function capture(preset, firmware, pcmFile) {
  const synth = await OfflineVaSynth.open({ model: 'la303', sampleRate, assetBase, firmware });
  try {
    synth.send(la303Command('mode', 2));
    synth.send(la303Command('track', 0));
    synth.send(la303Command('sync', 0));
    synth.send(la303Command('tempo', preset.bpm));
    for (const packet of la303Patch(preset.patch)) synth.send(packet);
    synth.send(la303Pattern(0, 0, 0, preset.steps, preset.triplet));
    synth.render(sampleRate / 4);
    synth.send(la303Command('run', 1));

    const framesPerStep = sampleRate * 60 / preset.bpm / (preset.triplet ? 3 : 4);
    const stepCount = preset.steps.length * loops;
    const length = Math.round(stepCount * framesPerStep);
    const pcm = new Float32Array(length);
    const probes = [];
    let peak = 0, energy = 0, differenceEnergy = 0, previous = 0;
    for (let frame = 0; frame < length; frame += hop) {
      const count = Math.min(hop, length - frame);
      const { left } = synth.render(count);
      pcm.set(left, frame);
      for (const sample of left) {
        peak = Math.max(peak, Math.abs(sample));
        energy += sample * sample;
        differenceEnergy += (sample - previous) ** 2;
        previous = sample;
      }
      // A latch is sampled at the first 32-frame boundary at or after the probe.
      const next = (0.25 + probes.length / 2) * framesPerStep;
      if (probes.length < stepCount * 2 && frame + count >= next) {
        const stats = synth.stats();
        const pins = pinNames.map(name => stats[name]);
        if (!pins.every(Number.isInteger)) throw new Error('Missing board state for ' + preset.name);
        probes.push(pins);
      }
    }
    if (!Number.isFinite(energy) || energy <= 0 || probes.length !== stepCount * 2)
      throw new Error('Incomplete or silent capture for ' + preset.name);
    const samples = Buffer.from(pcm.buffer);
    if (endianness() === 'BE') samples.swap32();
    writeFileSync(pcmFile, samples);
    return { probes, peak, rms: Math.sqrt(energy / length), brightness: Math.sqrt(differenceEnergy / energy) };
  } finally { synth.close(); }
}

const rows = [];
for (const [index, preset] of LA303_PRESETS.entries()) {
  const ref = await capture(preset, original, join(directory, `${index}-reference.f32`));
  const libre = await capture(preset, undefined, join(directory, `${index}-libre.f32`));
  const absDb = (a, b) => Math.abs(20 * Math.log10(a / b));
  rows.push({
    checks: ref.probes.length,
    differences: ref.probes.filter((p, i) => p.some((v, j) => v !== libre.probes[i][j])).length,
    peakDbDifference: absDb(ref.peak, libre.peak),
    rmsDbDifference: absDb(ref.rms, libre.rms),
    firstDifferenceDbDifference: absDb(ref.brightness, libre.brightness),
  });
}
process.stdout.write(JSON.stringify({ presets: LA303_PRESETS, rows }));
