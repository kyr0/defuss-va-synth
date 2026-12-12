import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { OfflineVaSynth } from '../../../src/transport/offline.ts';
import {
  BLOCKS, KNOB_BYTES, LED_PLACE, absorb, button, complete, decode, dt1, lcdLines, lit, messages, nameOf, parseDt1, performanceDt1, pot, remoteChannel, requests, rq1,
  type Performance,
} from '../../../src/jl8000/protocol.ts';
import { Face } from './panel.tsx';
import { attributes } from '../../shared/vnode.ts';

test('remote SysEx, DT1 and RQ1 encode as the emulator and the manual define them', () => {
  expect([...button(142, true)]).toEqual([0xf0, 0x7d, 2, 0, 0, 8, 14, 1, 0xf7]);
  expect([...pot(21, 900)]).toEqual([0xf0, 0x7d, 3, 1, 5, 3, 8, 4, 0xf7]);
  expect([...pot(21, 5000)].slice(5, 8)).toEqual([3, 15, 15]);
  // The repo's amp-sustain edit (demo/score.test.ts): F0 41 10 00 06 12 01 00 40 38 40 sum F7.
  expect([...dt1(BLOCKS.upper.at + 0x38, [64])]).toEqual([0xf0, 0x41, 0x10, 0, 6, 0x12, 1, 0, 0x40, 0x38, 0x40, 0x47, 0xf7]);
  expect(parseDt1(dt1(BLOCKS.lower.at + 3, [1, 2, 3]))).toEqual({ at: BLOCKS.lower.at + 3, data: [1, 2, 3] });
  const bad = dt1(0, [5]); bad[bad.length - 2]! ^= 1;
  expect(parseDt1(bad)).toBeNull();
  expect([...remoteChannel()].slice(6, 11)).toEqual([0, 0, 0, 9, 14]);
  expect(requests().map((r) => [...r.subarray(10, 14)])).toEqual([[0, 0, 0, 0x24], [0, 0, 0, 7], [0, 0, 0, 7], [0, 0, 1, 0x6f], [0, 0, 1, 0x6f]]);
});

test('the out stream splits into messages, skipping the engine’s padded real-time bytes', () => {
  const stream = Uint8Array.of(0xfe, 0, 0, 0x90, 60, 100, 0xf0, 0x7d, 1, ...Array.from({ length: 40 }, () => 65), 0xf7, 0xc0, 5, 0x80, 60, 0);
  const out = [...messages(stream)].map(decode);
  expect(out[0]).toEqual({ kind: 'note', note: 60, on: true });
  expect(out[1]).toMatchObject({ kind: 'lcd' });
  expect(lcdLines((out[1] as { ddram: number[] }).ddram).map((l) => l.length)).toEqual([16, 16]);
  expect(out[2]).toBeNull();
  expect(out[3]).toEqual({ kind: 'note', note: 60, on: false });
  // Every LED number 0-70 but the matrix's gaps has one place, inside latches 8-23.
  expect(LED_PLACE.size).toBe(71);
  for (const [, [latch, bit]] of LED_PLACE) expect(latch >= 8 && latch < 24 && bit < 8).toBe(true);
  const latches = Array.from({ length: 32 }, () => 0); latches[9] = 0x80;
  expect([lit(latches, 42), lit(latches, 41)]).toEqual([true, false]);
});

test('a performance captured by RQ1 comes back unchanged after another one was selected', async () => {
  const root = new URL('../../../', import.meta.url);
  const synth = await OfflineVaSynth.open({
    model: 'jp8000', firmware: new Uint8Array(readFileSync(new URL('firmware/jp8000-free.bin', root))), sampleRate: 44100,
    assetBase: new URL('engines/', root), prerollFrames: 4 * 44100,
  });
  const capture = () => {
    // One request per 0.5 s: each reply takes the firmware 210-360 ms.
    const p: Partial<Performance> = {};
    for (const r of requests()) {
      synth.send(r); synth.render(22050);
      for (const m of messages(synth.takeMidiOut())) { const d = decode(m); if (d?.kind === 'dt1') absorb(p, d.at, d.data); }
    }
    return p;
  };
  try {
    const first = capture();
    expect(complete(first)).toBe(true);
    const name = nameOf(first.common!);
    expect(name.length).toBeGreaterThan(0);
    synth.send(button(80, true)); synth.render(4410); synth.send(button(80, false)); synth.render(44100);
    const second = capture();
    expect(nameOf(second.common!)).not.toBe(name);
    for (const m of performanceDt1(first as Performance)) synth.send(m);
    synth.render(44100);
    expect(capture()).toEqual(first);
    // Requests for different blocks may overlap (engine.ts): both replies come back, each under its own address.
    const overlapped: Partial<Performance> = {};
    synth.send(rq1(BLOCKS.upper.at, BLOCKS.upper.size)); synth.send(rq1(BLOCKS.common.at, BLOCKS.common.size));
    synth.render(66150);
    for (const m of messages(synth.takeMidiOut())) { const d = decode(m); if (d?.kind === 'dt1') absorb(overlapped, d.at, d.data); }
    expect(overlapped).toEqual({ upper: first.upper, common: first.common });
    // Requests sent with the VALUE UP press read the sound the press selects (sync.ts): the firmware
    // answers the first at its reply tick after next, by when the patch has loaded, and the second a tick later. Each
    // reply holds the KNOB_BYTES asked for.
    const knobs = () => {
      const p: Partial<Performance> = {};
      for (const m of messages(synth.takeMidiOut())) { const d = decode(m); if (d?.kind === 'dt1') absorb(p, d.at, d.data); }
      return p;
    };
    const ask = () => { synth.send(rq1(BLOCKS.upper.at, KNOB_BYTES)); synth.send(rq1(BLOCKS.lower.at, KNOB_BYTES)); };
    let before = first.upper!.slice(0, KNOB_BYTES);
    for (let i = 0; i < 4; i++) {
      synth.send(button(80, true)); ask();
      synth.render(4410); synth.send(button(80, false)); synth.render(22050);
      const early = knobs();
      for (const part of [early.upper!, early.lower!]) expect(part.slice(0, KNOB_BYTES).every((v) => v >= 0) && part.slice(KNOB_BYTES).every((v) => v === -1)).toBe(true);
      synth.render(44100); ask(); synth.render(26460);
      expect(knobs()).toEqual(early);
      expect(early.upper!.slice(0, KNOB_BYTES)).not.toEqual(before);
      before = early.upper!.slice(0, KNOB_BYTES);
    }
  } finally { synth.close(); }
}, 120000);

test('a knob sync reads every patch byte a knob or slider shows', () => {
  const face = Face({ lever: null, onSwitch() {}, onPot() {}, onVolume() {}, onGrab() {} });
  const offsets = attributes(face, 'data-param').filter((p) => p.startsWith('p:')).map((p) => Number(p.slice(2)));
  expect(offsets.length).toBeGreaterThan(30);
  // The LFO 2 depth knob (data-param="lfo2") shows byte 0x1a, 0x2d or 0x35 as byte 0x14 selects.
  expect(Math.max(...offsets, 0x14, 0x1a, 0x2d, 0x35)).toBe(KNOB_BYTES - 1);
});
