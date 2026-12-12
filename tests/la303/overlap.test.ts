import { expect, test } from 'bun:test';
import { OfflineVaSynth, LA303_PRESETS, la303Patch } from '../../src/index.ts';
import { createOverlap, type Overlap } from '../../src/la303/overlap.ts';

const on = (pitch: number, velocity = 90) => Uint8Array.of(0x90, pitch, velocity);
const off = (pitch: number) => Uint8Array.of(0x80, pitch, 0);
const rows = (messages: Uint8Array[]) => messages.map(m => [...m]);

test('retrigger releases the sounding note before an overlapping one, and drops its later note-off', () => {
  const route = createOverlap(() => 'retrigger');
  expect(rows(route(on(36)))).toEqual([[0x90, 36, 90]]);
  expect(rows(route(on(39)))).toEqual([[0x80, 36, 0], [0x90, 39, 90]]);
  expect(rows(route(off(36)))).toEqual([]);
  expect(rows(route(Uint8Array.of(0x90, 39, 0)))).toEqual([[0x90, 39, 0]]);
  expect(rows(route(Uint8Array.of(0xb0, 64, 127)))).toEqual([[0xb0, 64, 127]]);
});

test('slide passes every message unchanged', () => {
  const route = createOverlap(() => 'slide');
  for (const m of [on(36), on(39), off(36), off(39)]) expect(rows(route(m))).toEqual([[...m]]);
});

// The user's report: played over MIDI, overlapping notes faded out instead of starting over.
test('overlapping notes restart the envelopes in retrigger mode and fade in slide mode', async () => {
  const rate = 32000, notes = [36, 39, 43, 46, 48, 43, 39, 36];
  async function attacks(mode: Overlap) {
    const synth = await OfflineVaSynth.open({ model: 'la303', sampleRate: rate, assetBase: new URL('../../engines/', import.meta.url) });
    const route = createOverlap(() => mode), send = (m: Uint8Array) => { for (const out of route(m)) synth.send(out); };
    try {
      for (const packet of la303Patch(LA303_PRESETS[0]!.patch)) synth.send(packet);
      synth.render(rate / 4);
      const peaks: number[] = [];
      notes.forEach((pitch, i) => {
        send(on(pitch));
        if (i) send(off(notes[i - 1]!));
        let peak = 0;
        for (const v of synth.render(Math.round(0.06 * rate)).left) peak = Math.max(peak, Math.abs(v));
        peaks.push(peak);
        synth.render(Math.round(0.12 * rate));
      });
      return peaks;
    } finally {
      synth.close();
    }
  }
  const retrigger = await attacks('retrigger'), slide = await attacks('slide');
  expect(Math.min(...retrigger)).toBeGreaterThan(0.8 * retrigger[0]!);
  expect(slide.at(-1)!).toBeLessThan(0.5 * slide[0]!);
}, 60000);
