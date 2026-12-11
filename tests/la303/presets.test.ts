import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { OfflineVaSynth } from '../../src/index.ts';
import { LA303_PRESETS, type La303Preset } from '../../src/la303/presets.ts';
import { isLa303Patch, la303Patch, la303Pattern, la303Command } from '../../src/la303/protocol.ts';

const genres = ['Trance', 'Techno', 'Eurodance', 'Industrial'] as const;

test('factory selectors have unique names, timbres and phrases with at least four choices in each genre', () => {
  expect(new Set(LA303_PRESETS.map(p => p.genre))).toEqual(new Set(genres));
  expect(new Set(LA303_PRESETS.map(p => p.name)).size).toBe(LA303_PRESETS.length);
  const patches = new Set<string>(), patterns = new Set<string>();
  for (const p of LA303_PRESETS) {
    expect(isLa303Patch(p.patch)).toBe(true);
    // Level or tempo alone does not distinguish an additional factory sound.
    const { cutoff, resonance, envMod, decay, accent, waveform } = p.patch;
    patches.add(JSON.stringify([cutoff, resonance, envMod, decay, accent, waveform]));
    patterns.add(Array.from(la303Pattern(0, 0, 0, p.steps, p.triplet)).join(','));
    expect(p.steps.length).toBeLessThanOrEqual(p.triplet ? 15 : 16);
    expect(p.steps.length).toBeGreaterThan(0);
    let noteHeld = false;
    for (const step of p.steps) {
      if (step.time === 'tie') expect(noteHeld).toBe(true);
      else noteHeld = step.time !== 'rest';
    }
    expect(Object.isFrozen(p) && Object.isFrozen(p.patch) && Object.isFrozen(p.steps)).toBe(true);
    expect(p.steps.every(Object.isFrozen)).toBe(true);
  }
  expect(patches.size).toBe(LA303_PRESETS.length);
  expect(patterns.size).toBe(LA303_PRESETS.length);
  for (const genre of genres) {
    const group = LA303_PRESETS.filter(p => p.genre === genre);
    expect(group.length).toBeGreaterThanOrEqual(4);
    expect(new Set(group.map(p => p.patch.waveform))).toEqual(new Set([0, 1]));
    expect(group.some(p => p.triplet)).toBe(true);
    expect(group.some(p => !p.triplet)).toBe(true);
  }
});

async function play(preset: La303Preset, cycles: number, firmware?: Uint8Array) {
  const rate = 48000;
  const synth = await OfflineVaSynth.open({
    model: 'la303', sampleRate: rate, assetBase: new URL('../../engines/', import.meta.url), firmware,
  });
  try {
    synth.send(la303Command('mode', 2));
    synth.send(la303Command('track', 0));
    synth.send(la303Command('sync', 0));
    synth.send(la303Command('tempo', preset.bpm));
    synth.send(la303Pattern(0, 0, 0, preset.steps, preset.triplet));
    for (const packet of la303Patch(preset.patch)) synth.send(packet);
    synth.render(rate / 4);
    synth.send(la303Command('run', 1));
    const stepFrames = 60 / preset.bpm * rate / (preset.triplet ? 3 : 4);
    const stepCount = cycles * preset.steps.length;
    const logic: number[][] = [];
    let peak = 0, energy = 0, differenceEnergy = 0, previous = 0, frame = 0;
    // Quarter and three-quarter step probes catch attacks and normal gate releases. Ties,
    // rests, slides, accent latches and the pitch strobe counter remain visible at these times.
    for (let probe = 0; probe <= 2 * stepCount; ++probe) {
      const end = probe === 2 * stepCount;
      const position = end ? stepCount : 0.25 + 0.5 * probe;
      const target = Math.round(position * stepFrames);
      const { left, right } = synth.render(target - frame);
      for (let i = 0; i < left.length; i++) {
        const sample = left[i]!;
        if (!Number.isFinite(sample) || sample !== right[i]) throw new Error('Invalid mono output at frame ' + (frame + i));
        peak = Math.max(peak, Math.abs(sample));
        energy += sample * sample;
        differenceEnergy += (sample - previous) ** 2;
        previous = sample;
      }
      if (!end) {
        const state = synth.stats();
        const pins = [state.dac!, state.boardGate!, state.boardAccent!, state.boardSlide!, state.strobes!];
        if (!pins.every(Number.isInteger)) throw new Error('Missing controller pin readings');
        logic.push(pins);
      }
      frame = target;
    }
    return { logic, peak, rms: Math.sqrt(energy / frame), difference: Math.sqrt(differenceEnergy / energy) };
  } finally { synth.close(); }
}

for (const genre of genres) test('factory sequencer plays the ' + genre + ' audition', async () => {
  const preset = LA303_PRESETS.find(p => p.genre === genre)!;
  const { peak, rms } = await play(preset, 1);
  expect(peak).toBeGreaterThan(0.03);
  expect(peak).toBeLessThan(1);
  expect(rms).toBeGreaterThan(0.004);
}, 30000);

// LA303_ORIGINAL_ROM=/private/path/to/d650c-133.ic8 bun test tests/la303/presets.test.ts
const original = process.env.LA303_ORIGINAL_ROM;
test.skipIf(!original)('original uCOM-43 ROM and embedded libre firmware play every factory arrangement over two cycles', async () => {
  const rom = await readFile(original!);
  expect(createHash('sha256').update(rom).digest('hex')).toBe('13287a395f529c1a722d36e96b1bfa01cadce5f787747066a609e6309bdf6794');
  for (const preset of LA303_PRESETS) {
    const reference = await play(preset, 2, rom);
    const libre = await play(preset, 2);
    expect(libre.logic, preset.name).toEqual(reference.logic);
    // Free-running oscillator phase and the replacement's instruction timing can differ.
    // Compare peak, RMS and normalized first-difference energy over exactly the same two cycles.
    for (const metric of ['peak', 'rms', 'difference'] as const) {
      const db = 20 * Math.log10(libre[metric] / reference[metric]);
      expect(Math.abs(db), preset.name + ' ' + metric + ' dB').toBeLessThan(0.5);
    }
  }
}, 180000);
