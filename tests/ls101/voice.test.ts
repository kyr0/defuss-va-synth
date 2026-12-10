import { expect, test } from 'bun:test';
import { OfflineVaSynth, ls101Control } from '../../src/index.ts';
const assetBase = new URL('../../engines/', import.meta.url);
const open = (sampleRate = 48000) => OfflineVaSynth.open({ model: 'ls101', sampleRate, assetBase });
const note = (on: boolean, n: number) => Uint8Array.of(on ? 0x90 : 0x80, n, on ? 100 : 0);
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

test('a ROM-free voice starts silent and plays concert A in both output channels', async () => {
  const s = await open();
  expect(rms(s.render(511).left)).toBe(0);
  for (const [k, v] of [
    ['saw', 127],
    ['pulse', 0],
    ['sub', 0],
    ['cutoff', 127],
    ['resonance', 0],
    ['vcaMode', 1],
  ] as const)
    s.send(ls101Control(k, v));
  s.send(note(true, 69));
  s.render(4800);
  const { left, right } = s.render(48000);
  expect(left).toEqual(right);
  expect(rms(left)).toBeGreaterThan(0.06);
  let rises = 0;
  for (let i = 1; i < left.length; i++) if (left[i - 1] < 0 && left[i] >= 0) rises++;
  expect(Math.abs(rises - 440)).toBeLessThanOrEqual(1);
  s.send(note(false, 69));
  s.render(4800);
  expect(rms(s.render(256).left)).toBeLessThan(0.00001);
  s.close();
});
