import { expect, test } from 'bun:test';
import {
  OfflineVaSynth,
  ls101Control as cc,
  ls101Command as cmd,
  ls101CV,
  ls101Patch,
  LS101_INIT,
  type Ls101Patch,
} from '../../src/index.ts';
import { renderRecording } from '../../docs/ls101/src/take.ts';
import { wav } from '../../demo/score.ts';
import type { TimedPacket } from '../../docs/ls101/src/state.ts';

const assets = new URL('../../engines/', import.meta.url);
const on = (n: number) => Uint8Array.of(0x90, n, 100),
  off = (n: number) => Uint8Array.of(0x80, n, 0);
const open = (rate = 48000) => OfflineVaSynth.open({ model: 'ls101', sampleRate: rate, assetBase: assets });
const clean: Ls101Patch = {
  ...LS101_INIT,
  saw: 127,
  pulse: 0,
  sub: 0,
  noise: 0,
  vcfEnv: 0,
  vcfMod: 0,
  keyFollow: 0,
  resonance: 0,
  cutoff: 127,
  vcaMode: 1,
};
const apply = (s: OfflineVaSynth, p: Partial<Ls101Patch>) => {
  for (const b of ls101Patch({ ...clean, ...p })) s.send(b);
};
const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length);
const hz = (x: Float32Array, rate: number) => {
  let n = 0;
  for (let i = 1; i < x.length; i++) if (x[i] >= 0 && x[i - 1] < 0) n++;
  return (n * rate) / x.length;
};
function magnitude(x: Float32Array, f: number, rate: number) {
  let re = 0,
    im = 0;
  for (let i = 0; i < x.length; i++) {
    const p = (2 * Math.PI * f * i) / rate;
    re += x[i] * Math.cos(p);
    im += x[i] * Math.sin(p);
  }
  return (Math.hypot(re, im) * 2) / x.length;
}
async function held(p: Partial<Ls101Patch>, rate = 48000) {
  const s = await open(rate);
  apply(s, p);
  s.send(on(69));
  s.render(rate / 2);
  const x = s.render(rate / 2).left;
  s.close();
  return x;
}

test('divider frequencies and pulse spectra are measurable at the audio output', async () => {
  for (const [subMode, f] of [
    [0, 220],
    [1, 110],
    [2, 110],
  ]) {
    const x = await held({ saw: 0, sub: 127, subMode });
    expect(Math.abs(hz(x, 48000) - f)).toBeLessThan(3);
    const even = magnitude(x, 2 * f, 48000) / magnitude(x, f, 48000);
    if (subMode === 2) expect(even).toBeGreaterThan(0.3);
    else expect(even).toBeLessThan(0.02);
  }
  const sq = await held({ saw: 0, pulse: 127, width: 0 }),
    pwm = await held({ saw: 0, pulse: 127, width: 64 });
  expect(magnitude(sq, 880, 48000) / magnitude(sq, 440, 48000)).toBeLessThan(0.02);
  expect(magnitude(pwm, 880, 48000) / magnitude(pwm, 440, 48000)).toBeGreaterThan(0.3);
});
test('four-pole stopband attenuates upper partials and resonance oscillates from silence', async () => {
  const bright = await held({}),
    dark = await held({ cutoff: 75 });
  const ratio = (f: number) => magnitude(dark, f, 48000) / magnitude(bright, f, 48000);
  expect(ratio(1760) / ratio(440)).toBeLessThan(0.25);
  const s = await open();
  apply(s, { saw: 0, cutoff: 66 });
  s.render(96000);
  s.send(cc('resonance', 127));
  s.send(on(60));
  s.render(96000);
  const x = s.render(24000).left,
    f = hz(x, 48000);
  expect(rms(x)).toBeGreaterThan(0.04);
  expect(f).toBeGreaterThan(20);
  // At full key follow the self-oscillating filter tracks the keyboard an octave per octave; key transpose moves only
  // the oscillator, so the filter stays where the key put it.
  s.send(cc('keyFollow', 127));
  s.render(24000);
  const tracked = hz(s.render(24000).left, 48000);
  s.send(on(72));
  s.send(off(60));
  s.render(24000);
  expect(Math.abs(hz(s.render(24000).left, 48000) / (tracked * 2) - 1)).toBeLessThan(0.04);
  // The key that sets the transpose is a closed contact like any other: release it, and 72 sounds again.
  s.send(cmd('transposeKey', 1));
  s.send(on(67));
  s.render(960);
  s.send(off(67));
  s.send(cmd('transposeKey', 0));
  s.render(24000);
  expect(Math.abs(hz(s.render(24000).left, 48000) / (tracked * 2) - 1)).toBeLessThan(0.04);
  s.close();
});
test('all supported endpoint rates, octave ranges, pitch bend and 1 V/oct CV', async () => {
  for (const rate of [8000, 44100, 48000, 96000, 192000]) {
    const s = await open(rate);
    apply(s, {});
    s.send(on(69));
    s.render(rate / 10);
    // The ROM writes the range and keyboard DACs at its next panel scan: let a change settle before measuring.
    const f = () => (s.render(rate / 20), hz(s.render(rate / 4).left, rate));
    expect(Math.abs(f() - 440)).toBeLessThan(5);
    for (const [i, target] of [
      [0, 220],
      [2, 880],
      [3, 1760],
    ]) {
      s.send(cc('range', i));
      expect(Math.abs(f() - target)).toBeLessThan(6);
    }
    s.send(cc('range', 1));
    s.send(cc('bendVco', 127));
    s.send(Uint8Array.of(0xe0, 127, 127));
    // Full bend at full VCO depth: 17.9435 - 15.1466 + 14.9549 semitones, the bend curve calibration.h fits to the reference.
    expect(Math.abs(f() - 440 * 2 ** ((17.9435 - 15.1466 + 14.9549) / 12))).toBeLessThan(8);
    s.send(Uint8Array.of(0xe0, 0, 64));
    s.send(ls101CV(2));
    expect(Math.abs(f() - 261.6256)).toBeLessThan(6);
    s.send(ls101CV(3));
    expect(Math.abs(f() - 523.2511)).toBeLessThan(6);
    s.close();
  }
  await expect(open(7999)).rejects.toThrow();
  await expect(open(192001)).rejects.toThrow();
});
test('ADSR timings and VCA gate bypass, independent LFO wave and PWM routing', async () => {
  const s = await open();
  apply(s, { vcaMode: 0, attack: 127, decay: 0, sustain: 64, release: 0 });
  s.send(on(69));
  s.render(96000);
  let e = s.stats().envelope;
  expect(e).toBeGreaterThan(0.5);
  expect(e).toBeLessThan(0.95);
  s.render(100800);
  // Sustain follows the curve calibration.h fits to the reference: the VCA passes x - 0.05211 (1 - x)^1.75 of the fader
  // position x, held as an envelope above its 0.055 threshold.
  const x = 64 / 127;
  expect(Math.abs(s.stats().envelope - (0.055 + 0.945 * (x - 0.05211 * (1 - x) ** 1.75)))).toBeLessThan(0.003);
  s.send(off(69));
  s.render(960); // the gate closes at the ROM's next panel scan, a few milliseconds later
  expect(s.stats().envelope).toBeLessThan(0.001);
  s.close();
  const pwm = await held({ saw: 0, pulse: 127, pwm: 2, width: 100, lfoWave: 0 });
  const unselected = await held({ saw: 0, pulse: 127, pwm: 2, width: 100, lfoWave: 3 });
  expect(pwm).toEqual(unselected);
  // In Gate mode the VCA ignores the envelope: a slow attack and zero sustain change nothing.
  const gate = await held({ vcaMode: 1, attack: 127, sustain: 0 });
  expect(rms(gate)).toBeGreaterThan(0.02);
  expect(gate).toEqual(await held({ vcaMode: 1 }));
});
test('independent instances and nonaligned render blocks produce identical PCM, including random modulation', async () => {
  const a = await open(),
    b = await open(),
    silent = await open();
  const score = [
    ...ls101Patch({ ...clean, noise: 41, vcfMod: 76, lfoWave: 2 }).map((bytes) => ({ frame: 0, bytes })),
    { frame: 13, bytes: on(57) },
    { frame: 997, bytes: on(65) },
    { frame: 2033, bytes: off(65) },
    { frame: 3077, bytes: off(57) },
  ];
  a.schedule(score);
  b.schedule(score);
  const x = a.render(6143).left,
    joined = new Float32Array(x.length);
  for (let off = 0; off < x.length; off += 73) joined.set(b.render(Math.min(73, x.length - off)).left, off);
  expect(joined).toEqual(x);
  expect(rms(x)).toBeGreaterThan(0.02);
  expect(rms(silent.render(6143).left)).toBe(0);
  a.close();
  b.close();
  silent.close();
});
test('WAV take beginning mid-note equals a slice of the uninterrupted stereo render, sample for sample', async () => {
  const s = await open(),
    rate = 48000,
    start = 1837,
    end = 11539;
  const events: TimedPacket[] = [
    [0, Array.from(cc('noise', 80))],
    [318, Array.from(on(60))],
    [7087, Array.from(cc('cutoff', 103))],
    [9322, Array.from(off(60))],
  ];
  s.schedule(events.map(([frame, bytes]) => ({ frame, bytes: Uint8Array.from(bytes) })));
  const live = s.render(end);
  s.close();
  const ref = wav(live.left.slice(start), live.right.slice(start), rate, 1);
  const out = await renderRecording(
    { start, end, rate, seconds: (end - start) / rate, events },
    rate,
    0,
    assets,
    () => {},
  );
  expect(Buffer.compare(Buffer.from(ref), Buffer.from(out))).toBe(0);
});
test('extreme modulation and resonance stay finite across fast automation at both rate limits', async () => {
  for (const rate of [8000, 192000]) {
    const s = await open(rate);
    apply(s, {
      saw: 127,
      pulse: 127,
      noise: 127,
      sub: 127,
      resonance: 127,
      vcfEnv: 127,
      vcfMod: 127,
      vcoMod: 127,
      width: 127,
      leverMod: 127,
    });
    for (let i = 0; i < 64; i++) {
      s.send(on((i * 37) % 128));
      s.send(cc('lfoWave', i % 4));
      s.send(cc('pwm', i % 3));
      s.send(cc('cutoff', i % 2 ? 127 : 0));
      const x = s.render(237).left;
      expect(x.every((v) => Number.isFinite(v) && Math.abs(v) < 1)).toBe(true);
    }
    s.close();
  }
});
