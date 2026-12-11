import { expect, test } from 'bun:test';
import { la303Pattern, LA303_PRESETS } from '../../../src/index.ts';
import { bank, cleanSound, mergePresets, packRam, patternAt, unpackRam } from './state.ts';

const preset = LA303_PRESETS[0]!;
const sound = { name: 'Bass', patch: { ...preset.patch }, bpm: 130, steps: preset.steps, triplet: false };

test('battery memory survives the compact storage format and refuses anything but 3,072 nibbles', () => {
  const ram = Uint8Array.from({ length: 3072 }, (_, i) => (i * 7) & 15);
  expect(unpackRam(packRam(ram))).toEqual(ram);
  expect(() => packRam(new Uint8Array(3071))).toThrow(/3,072/);
  expect(() => packRam(Uint8Array.of(...ram.subarray(1), 16))).toThrow(/3,072/);
  expect(() => unpackRam('zz')).toThrow(/battery memory/);
});

test('a pattern written as the board stores it reads back with its end marker, rests, flags and triplet grid', () => {
  const ram = new Uint8Array(3072);
  const steps = [{ key: 7, accent: true }, { key: 0, time: 'rest' as const }, { key: 12, up: true, slide: true }];
  for (const [triplet, track, section, slot] of [[false, 0, 0, 0], [true, 5, 1, 7]] as const) {
    const packet = la303Pattern(Math.floor(track / 2), section, slot, steps, triplet);
    const at = 0x400 + Math.floor(track / 2) * 0x200 + section * 0x100 + slot * 16;
    ram.set(packet.subarray(8, 24), at);
    ram.set(packet.subarray(24, 40), at + 128);
    const read = patternAt(ram, track, section, slot);
    expect(read.triplet).toBe(triplet);
    expect(read.steps.map(s => [s.key, s.time, !!s.accent, !!s.up, !!s.slide])).toEqual([
      [7, 'note', true, false, false], [0, 'rest', false, false, false], [12, 'note', false, true, true]]);
  }
});

test('presets are whitelisted at the boundary; banks need their format, version and valid entries', () => {
  const clean = cleanSound({ ...sound, extra: 'dropped', steps: [{ key: 3, accent: true, bogus: 1 }] });
  expect(Object.keys(clean).sort()).toEqual(['bpm', 'id', 'name', 'patch', 'saved', 'steps', 'triplet']);
  expect(clean.steps).toEqual([{ key: 3, time: 'note', accent: true }]);
  expect(cleanSound({ ...clean }).id).toBe(clean.id);
  for (const bad of [{ ...sound, name: ' ' }, { ...sound, bpm: 39 }, { ...sound, steps: [] }, { ...sound, triplet: true, steps: Array(16).fill({ key: 0 }) }])
    expect(() => cleanSound(bad)).toThrow();
  expect(() => bank({ format: 'defuss-la303-presets', version: 2, presets: [] })).toThrow(/version 1/);
  expect(bank({ format: 'defuss-la303-presets', version: 1, presets: [sound] })[0]!.name).toBe('Bass');
});

test('a stored name replaces its preset in place and keeps its id; the library holds at most 300', () => {
  const first = cleanSound(sound), other = cleanSound({ ...sound, name: 'Lead' });
  const merged = mergePresets([first, other], [cleanSound({ ...sound, bpm: 140 })]);
  expect(merged.map(p => [p.name, p.id, p.bpm])).toEqual([['Bass', first.id, 140], ['Lead', other.id, 130]]);
  const many = Array.from({ length: 301 }, (_, i) => cleanSound({ ...sound, name: 'P' + i }));
  expect(() => mergePresets([], many)).toThrow(/300/);
});
