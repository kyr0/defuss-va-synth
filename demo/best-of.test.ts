import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { FREE_JP8000_SHA256 } from '../src/device.ts';
import { categories, describeTake, GAP, takeEnd, takeEvents, type BestOf } from './best-of.ts';

const bestOf = JSON.parse(readFileSync(new URL('best-of.json', import.meta.url), 'utf8')) as BestOf;

test('the best-of was measured on the bundled free image', () => {
  // scripts/best-of.mjs measures each take's gain on firmware/jp8000-free.bin: a new image needs new measurements.
  expect(bestOf.firmwareSha256).toBe(FREE_JP8000_SHA256);
  const all = [...bestOf.songs, ...bestOf.patterns];
  expect(new Set(all.map((take) => take.id)).size).toBe(all.length);
  for (const take of all) {
    expect(Number.isFinite(take.gainDb)).toBe(true);
    expect(take.events.length).toBeGreaterThan(0);
    expect(take.events.every(([time]) => time >= 0 && time <= take.seconds)).toBe(true);
  }
  for (const take of bestOf.patterns) expect(Object.keys(categories)).toContain(take.category!);
});

test('a take starts with every channel reset, then plays its events after the gap', () => {
  const take = bestOf.patterns[0]!;
  const rate = 48000, start = 1000;
  const events = takeEvents(take, start, rate);
  const reset = events.slice(0, 48);
  expect(reset.every((e) => e.frame === start)).toBe(true);
  expect(new Set(reset.map((e) => `${e.bytes[0]! & 15}:${e.bytes[1]}`)).size).toBe(48);
  const played = events.slice(48);
  expect(played.map((e) => Array.from(e.bytes))).toEqual(take.events.map(([, ...bytes]) => bytes));
  expect(played[0]!.frame).toBe(start + Math.round((GAP + take.events[0]![0]) * rate));
  expect(takeEnd(take, start, rate)).toBe(start + Math.round((GAP + take.seconds) * rate));
  expect(describeTake(take)).toStartWith(`${categories[take.category!]} · `);
  expect(describeTake(bestOf.songs[0]!)).toStartWith(`Demo song ${bestOf.songs[0]!.number} · `);
});
