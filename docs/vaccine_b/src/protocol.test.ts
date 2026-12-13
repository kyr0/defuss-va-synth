import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { OfflineVaSynth } from '../../../src/transport/offline.ts';
import { bankSelect, EDIT, messages, nameOf, PAGE_A, PAGE_B, paramChange, parseSingle, programChange, requestSingle, singleDump } from '../../../src/virus/protocol.ts';

const root = new URL('../../../', import.meta.url);
// The bundled free firmware, which the site boots by default, and the user's own image (make firmware) when present.
const images = [new URL('firmware/vaccine-b-free.bin', root), new URL('input/virus-b.bin', root)].filter((image) => existsSync(image));

test('a single dump round-trips and a wrong checksum is refused', () => {
  const data = Array.from({ length: 256 }, (_, i) => (i * 7) & 127);
  const dump = singleDump(0, EDIT, data);
  expect(parseSingle(dump)).toEqual({ bank: 0, program: EDIT, data });
  const broken = dump.slice(); broken[9 + 256] ^= 1;
  expect(parseSingle(broken)).toBeNull();
  expect([...messages(Uint8Array.of(0x90, 60, 100, ...dump, 0xc0, 3))].map((m) => m.length)).toEqual([3, dump.length, 2]);
});

for (const image of images) test(`the engine answers dumps, program changes and page A/B changes (${image.pathname.split('/').pop()})`, async () => {
  const synth = await OfflineVaSynth.open({ model: 'virus-b', firmware: new Uint8Array(readFileSync(image)), sampleRate: 44100, assetBase: new URL('engines/', root) });
  try {
    const run = (seconds: number) => { synth.render(Math.round(seconds * 44100)); return synth.takeMidiOut(); };
    const read = (bank: number, program: number) => { synth.send(requestSingle(bank, program)); return [...messages(run(0.2))].map(parseSingle).find(Boolean)!; };
    run(1.5);
    // A ROM bank's single and, after selecting it, the edit buffer hold the same patch.
    const rom = read(4, 5);
    expect([rom.bank, rom.program, nameOf(rom.data).length > 0]).toEqual([4, 5, true]);
    synth.send(bankSelect(4)); synth.send(programChange(5)); run(0.3);
    const edit = read(0, EDIT);
    expect(nameOf(edit.data)).toBe(nameOf(rom.data));
    // Cutoff (page A 40) and Osc3 Volume (page B 42) read back as written.
    synth.send(paramChange(PAGE_A, 40, 17)); synth.send(paramChange(PAGE_B, 42, 99)); run(0.1);
    const changed = read(0, EDIT).data;
    expect([changed[40], changed[128 + 42]]).toEqual([17, 99]);
    // A dump of an edit buffer read before (a saved preset) restores it. A ROM single's bytes would not: the edit
    // buffer holds them in a newer preset version (byte 0) with page B moved, so presets are read from the edit buffer.
    synth.send(singleDump(0, EDIT, edit.data)); run(0.3);
    expect(read(0, EDIT).data).toEqual(edit.data);
    expect(edit.data[0]).not.toBe(rom.data[0]);
  } finally { synth.close(); }
}, 60000);
