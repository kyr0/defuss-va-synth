/**
 * The LS-101 driver (native/ls101/driver.h): MIDI, panel commands, virtual jacks and sequence import around the 80C49
 * board. The controller program's own behavior is checked against the original ROM's recorded pins and RAM in
 * board.test.ts; these tests cover what the driver adds. The ROM acts at its panel scans, a few milliseconds apart, so a
 * step renders 10 ms before reading the state.
 */
import { expect, test } from 'bun:test';
import {
  OfflineVaSynth,
  ls101Command as cmd,
  ls101Control as cc,
  ls101CV,
  ls101Pattern,
  decodeLs101Pattern,
  ls101Midi,
  decodeLs101Trace,
} from '../../src/index.ts';
const open = () =>
  OfflineVaSynth.open({
    model: 'ls101',
    sampleRate: 48000,
    assetBase: new URL('../../engines/', import.meta.url),
  });
const on = (n: number) => Uint8Array.of(0x90, n, 100),
  off = (n: number) => Uint8Array.of(0x80, n, 0);
function step(s: OfflineVaSynth, ...packets: Uint8Array[]) {
  for (const p of packets) s.send(p);
  s.render(480);
  return s.stats();
}

test('Gate + Trig uses last priority; Gate and LFO use low priority; gates retrigger independently of note fallback', async () => {
  for (const mode of [0, 1, 2]) {
    const s = await open();
    const a = step(s, cc('trigger', mode), on(55));
    const b = step(s, on(67));
    expect(b.note).toBe(mode === 0 ? 67 : 55);
    expect(b.triggers - a.triggers).toBe(mode === 0 ? 1 : 0);
    expect(step(s, off(55)).note).toBe(67);
    expect(step(s, off(67)).gate).toBe(0);
    s.close();
  }
});
test('virtual CV and gate override independently and leave controller outputs available', async () => {
  const s = await open();
  let st = step(s, on(60), ls101CV(3), cmd('gate', 0));
  expect(st.gateOutVolts).toBe(12);
  expect(st.cvOutVolts).toBe(2);
  expect(st.voiceGate).toBe(0);
  st = step(s, off(60), cmd('gate', 1));
  expect(st.gateOutVolts).toBe(0);
  expect(st.voiceGate).toBe(1);
  st = step(s, cmd('disconnectCV'), cmd('gate', 2));
  expect(st.cvConnected).toBe(0);
  expect(st.voiceGate).toBe(0);
  expect(() => ls101CV(NaN)).toThrow();
  expect(() => ls101CV(7.1)).toThrow();
  s.close();
});
test('trace replies preserve exact dispatch frames and raw packets', async () => {
  const s = await open();
  s.send(cmd('trace', 1));
  s.schedule([{ frame: 43, bytes: on(76) }]);
  s.render(100);
  expect(decodeLs101Trace(s.takeMidiOut())).toEqual({ frame: 43, bytes: on(76) });
  s.close();
});
test('an imported sequence reads back step for step; pitches outside the six-bit DAC are refused', async () => {
  const s = await open();
  const steps = [{ note: 60 }, { note: 60, legato: true }, { note: null }, { note: 41 }, { note: 104, legato: true }];
  s.send(ls101Pattern(steps));
  s.send(cmd('readPattern'));
  s.render(2400);
  expect(decodeLs101Pattern(s.takeMidiOut())).toEqual(steps.map((x) => ({ note: x.note, legato: !!x.legato })));
  expect(() => ls101Pattern([{ note: 40 }])).toThrow(RangeError);
  expect(() => ls101Pattern([{ note: 105 }])).toThrow(RangeError);
  expect(() => ls101Pattern(Array(101).fill({ note: 60 }))).toThrow();
  // A raw out-of-range packet (pitch 36: code 49) is ignored without breaking the render, and the sequence stays.
  s.send(Uint8Array.of(0xf0, 0x7d, 0x53, 0x31, 19, 49, 0, 0xf7));
  s.send(cmd('readPattern'));
  s.render(2400);
  expect(decodeLs101Pattern(s.takeMidiOut())?.length).toBe(steps.length);
  s.close();
});
test('the Web MIDI adapter keeps the selected channel and maps the transport bytes', () => {
  expect(ls101Midi([0x92, 60, 90], 2)).toBeNull();
  expect(ls101Midi([0x92, 60, 90], 3)).toEqual(Uint8Array.of(0x92, 60, 90));
  expect(ls101Midi([0x92, 60, 90], 0)).toEqual(Uint8Array.of(0x92, 60, 90));
  expect(ls101Midi([0xfa])).toEqual(cmd('start'));
  expect(ls101Midi([0xf8])).toEqual(cmd('midiTick'));
  expect(ls101Midi([0xfe])).toBeNull();
});
test('sequence entry, ties, rests, legato, an edit during playback and the 100-step limit work as docs/ls101 describes', async () => {
  const s = await open();
  const pitches = () => {
    s.send(cmd('readPattern'));
    s.render(2400);
    return decodeLs101Pattern(s.takeMidiOut())?.map((x) => (x.note === null ? 'rest' : `${x.note}${x.legato ? '~' : ''}`));
  };
  const press = (n: number) => step(s, on(n), off(n));
  step(s, cmd('load'));
  press(60);
  step(s, cmd('tie'), cmd('rest'), cmd('legato', 1));
  press(64);
  step(s, cmd('legato', 0));
  press(67);
  expect(step(s, cmd('load')).loading).toBe(0);
  expect(pitches()).toEqual(['60', '60~', 'rest', '64~', '67']);
  // Legato is the HOLD contact: released together with the Load that ends entry, it leaves HOLD off.
  step(s, cmd('load'), cmd('legato', 1));
  const ended = step(s, cmd('legato', 0), cmd('load'));
  expect([ended.loading, ended.panelHold]).toEqual([0, 0]);
  // Load while playing writes after the current step; the steps after the edit stay.
  step(s, cmd('clockSource', 1), cmd('play'));
  for (let i = 0; i < 2; i++) step(s, cmd('clockEdge', 1), cmd('clockEdge', 0));
  expect(s.stats().step).toBe(1);
  step(s, cmd('load'));
  press(72);
  step(s, cmd('load'));
  expect(pitches()).toEqual(['60', '60~', '72', '64~', '67']);
  s.close();
  const full = await open();
  step(full, cmd('load'));
  for (let i = 0; i < 103; i++) step(full, on(60 + (i % 12)), off(60 + (i % 12)));
  expect([full.stats().loading, full.stats().steps]).toEqual([0, 100]);
  full.close();
});
