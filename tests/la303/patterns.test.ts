import { expect, test } from 'bun:test';
import { OfflineVaSynth } from '../../src/index.ts';
import { LA303_PATTERNS, type La303PatternPreset } from '../../src/la303/patterns.ts';
import { LA303_PRESETS } from '../../src/la303/presets.ts';
import { la303Command, la303Patch, la303Pattern } from '../../src/la303/protocol.ts';

// The site's pattern selector: many patterns, by subgenres of Trance, Techno, House and Eurodance among others.
test('the library groups over 200 distinct patterns by subgenre, every one within the instrument', () => {
  expect(LA303_PATTERNS.length).toBeGreaterThanOrEqual(200);
  for (const genre of ['Trance', 'Techno', 'House', 'Eurodance'] as const)
    expect(new Set(LA303_PATTERNS.filter(p => p.genre === genre).map(p => p.style)).size).toBeGreaterThanOrEqual(4);
  expect(new Set(LA303_PATTERNS.map(p => p.name)).size).toBe(LA303_PATTERNS.length);
  const encodings = new Set<string>();
  for (const p of LA303_PATTERNS) {
    expect(Number.isInteger(p.bpm) && p.bpm >= 40 && p.bpm <= 300).toBe(true);
    expect(p.steps.length).toBeGreaterThan(0);
    expect(p.steps.length).toBeLessThanOrEqual(p.triplet ? 15 : 16);
    encodings.add(Array.from(la303Pattern(0, 0, 0, p.steps, p.triplet)).join(','));
  }
  expect(encodings.size).toBe(LA303_PATTERNS.length);
  // A factory preset's phrase stays choosable on its own, now that sound and pattern are chosen apart.
  for (const preset of LA303_PRESETS) {
    const found = LA303_PATTERNS.find(p => p.name === preset.name)!;
    expect(found.bpm).toBe(preset.bpm);
    expect(found.triplet).toBe(!!preset.triplet);
    expect(found.steps).toEqual(preset.steps);
  }
});

async function peak(pattern: La303PatternPreset) {
  const rate = 32000;
  const synth = await OfflineVaSynth.open({ model: 'la303', sampleRate: rate, assetBase: new URL('../../engines/', import.meta.url) });
  try {
    synth.send(la303Command('mode', 2)); synth.send(la303Command('track', 0)); synth.send(la303Command('sync', 0));
    synth.send(la303Command('tempo', pattern.bpm));
    synth.send(la303Pattern(0, 0, 0, pattern.steps, pattern.triplet));
    for (const packet of la303Patch(LA303_PRESETS[0]!.patch)) synth.send(packet);
    synth.render(rate / 4);
    synth.send(la303Command('run', 1));
    let max = 0;
    const { left } = synth.render(Math.round(60 / pattern.bpm * 4 * rate));
    for (const v of left) max = Math.max(max, Math.abs(v));
    return max;
  } finally {
    synth.close();
  }
}

test('the first pattern of every style plays on the libre controller', async () => {
  const styles = new Map<string, La303PatternPreset>();
  for (const p of LA303_PATTERNS) if (!styles.has(p.style)) styles.set(p.style, p);
  for (const [style, p] of styles) {
    const level = await peak(p);
    expect([style, level > 0.01]).toEqual([style, true]);
  }
}, 120000);
