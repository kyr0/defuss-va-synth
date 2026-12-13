import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { OfflineVaSynth } from '../../../src/transport/offline.ts';
import { EDIT, messages, parseSingle, programChange, requestSingle } from '../../../src/virus/protocol.ts';
import { BOOT, MAX_SECONDS, Recorder, renderPlan, renderTake } from './takes.ts';
import type { Take } from './state.ts';

const root = new URL('../../../', import.meta.url);
// The bundled free firmware, which the site boots by default, and the user's own image (make firmware) when present.
const images = [new URL('firmware/vaccine-b-free.bin', root), new URL('input/virus-b.bin', root)].filter((image) => existsSync(image));
const RATE = 44100;

test('a take is timed from its start and bounded', () => {
  let now = 10;
  const recorder = new Recorder([1, 2], () => now);
  now = 10.25; recorder.tap(Uint8Array.of(0x90, 60, 100));
  now = 11; expect(recorder.stop()).toEqual({ single: [1, 2], events: [[0.25, [0x90, 60, 100]]], seconds: 1 });
  expect(() => renderPlan({ seconds: MAX_SECONDS + 1 }, RATE, 0)).toThrow(RangeError);
});

for (const image of images) test(`a take renders on its own patch, the same each time (${image.pathname.split('/').pop()})`, async () => {
  const firmware = new Uint8Array(readFileSync(image));
  const open = () => OfflineVaSynth.open({ model: 'virus-b', firmware, sampleRate: RATE, assetBase: new URL('engines/', root), prerollFrames: BOOT * RATE });
  const editBuffer = (synth: OfflineVaSynth) => {
    synth.takeMidiOut(); synth.send(requestSingle(0, EDIT)); synth.render(RATE * 0.2);
    return [...messages(synth.takeMidiOut())].map(parseSingle).find(Boolean)!.data;
  };
  /** The edit buffer after program `n`: a single in the form presets keep. */
  async function single(n: number) {
    const synth = await open();
    try { synth.send(programChange(n)); synth.render(RATE * 0.3); return editBuffer(synth); } finally { synth.close(); }
  }
  /** Renders the take on an instrument that played program `before`; returns the audio and the patch it ended on. */
  async function render(take: Take, before: number) {
    const synth = await open();
    try {
      synth.send(programChange(before)); synth.render(RATE * 0.3);
      const { left } = renderTake(synth, take, RATE, 0.5);
      return { left, patch: editBuffer(synth) };
    } finally { synth.close(); }
  }
  const [first, second] = [await single(3), await single(9)];
  expect(first).not.toEqual(second);
  const take: Take = { single: first, events: [[0, [0x90, 57, 100]], [0.6, [0x80, 57, 64]]], seconds: 1 };
  const one = await render(take, 9), again = await render(take, 9);
  expect(Math.max(...one.left.map(Math.abs))).toBeGreaterThan(0.01);
  // The take's single replaced the patch the instrument played before. Its audio still depends on what played
  // before (free-running oscillator and LFO phases: a program change instead of the dump differs as much, probe
  // 2026-12-09), so the check is the patch, and that one start always renders the same.
  expect(one.patch).toEqual(first);
  expect(again.left).toEqual(one.left);
}, 120000);
