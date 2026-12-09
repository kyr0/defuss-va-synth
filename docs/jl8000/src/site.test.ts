import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { BestOf } from '../../../demo/best-of.ts';
import { attributes } from '../../shared/vnode.ts';
import { Demos, demoPath } from './views.tsx';
import { route } from './midi-input.ts';
import { BOOT, LEAD, MAX_SECONDS, Recorder, renderPlan } from './takes.ts';

test('external MIDI is routed like the instrument’s own keyboard', () => {
  // Notes, controllers and bend to the Remote Control channel (15), program changes to Performance Control (16).
  expect([...route([0x92, 64, 100], 0)!]).toEqual([0x9e, 64, 100]);
  expect([...route([0x92, 64, 0], 3)!]).toEqual([0x8e, 64, 0]);
  expect(route([0x92, 64, 100], 1)).toBeNull();
  expect([...route([0xb0, 1, 90], 0)!]).toEqual([0xbe, 1, 90]);
  expect([...route([0xe0, 0, 64], 0)!]).toEqual([0xee, 0, 64]);
  expect([...route([0xc4, 7], 0)!]).toEqual([0xcf, 7]);
  expect(route([0xf8], 0)).toBeNull();
});

test('a take records what was sent with its time, and renders after boot, settling and lead-in', () => {
  let now = 10;
  const performance = { common: [], upperPart: [], lowerPart: [], upper: [], lower: [] };
  const rec = new Recorder(performance, true, () => now);
  now = 10.25; rec.tap(Uint8Array.of(0x9e, 60, 100));
  now = 11.5; rec.tap(Uint8Array.of(0x8e, 60, 64));
  now = 12;
  const take = rec.stop();
  expect(take).toEqual({ performance, perform: true, events: [[0.25, [0x9e, 60, 100]], [1.5, [0x8e, 60, 64]]], seconds: 2 });
  expect(renderPlan(take, 48000, 3)).toEqual({ boot: BOOT * 48000, settle: 72000, lead: LEAD * 48000, frames: 5 * 48000 });
  expect(() => renderPlan({ seconds: MAX_SECONDS + 1 }, 48000, 0)).toThrow();
});

test('the Demos view lists every best-of take with its recording, and every recording', () => {
  const bestOf = JSON.parse(readFileSync(new URL('../../../demo/best-of.json', import.meta.url), 'utf8')) as BestOf;
  const sources = attributes(Demos({ bestOf }), 'src');
  const takes = [...bestOf.songs, ...bestOf.patterns];
  for (const take of takes) {
    expect(existsSync(new URL(`../${demoPath(take)}`, import.meta.url))).toBe(true);
    expect(sources.filter((src) => src === demoPath(take)).length).toBe(1);
  }
  expect(sources.length).toBe(takes.length);
  const recordings = ['songs', 'patterns'].flatMap((dir) => readdirSync(new URL(`../demos/${dir}/`, import.meta.url)).filter((f) => f.endsWith('.mp3')).map((f) => `demos/${dir}/${f}`));
  expect(recordings.sort()).toEqual(takes.map(demoPath).sort());
});
