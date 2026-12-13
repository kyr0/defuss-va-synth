// The instrument facade (src/instrument.ts) as a defuss-audio-processors host uses it: the specs it reads, the MIDI it
// hands over, and offline renders through the real engines. The Vaccine B part runs on the bundled free image, and on
// the user's image in input/ when present.
import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { INSTRUMENTS, jl8000, la303, ls101, vaccineB, OfflineVaSynth, la303Control, ls101Control, type InstrumentModel } from '../src/index.ts';
import { BLOCKS, absorb, messages, parseDt1, rq1, type Performance } from '../src/jl8000/protocol.ts';
import { EDIT, messages as virusMessages, parseSingle, requestSingle } from '../src/virus/protocol.ts';

const root = new URL('../', import.meta.url);
const assetBase = new URL('engines/', root);
const rate = 48000;
const virusImage = new URL('input/virus-b.bin', root);
const hasVirus = existsSync(virusImage);
const rows = (list: Uint8Array[]) => list.map((m) => [...m]);
const peak = (x: Float32Array, from = 0, to = x.length) => { let p = 0; for (let i = from; i < to; i++) p = Math.max(p, Math.abs(x[i]!)); return p; };
const note = (frame: number, pitch: number, on: boolean, channel = 0) => ({ frame, bytes: Uint8Array.of((on ? 0x90 : 0x80) | channel, pitch, on ? 100 : 0) });

test('every spec is a generator whose parameters are whole-number ranges with unique names, as ParamSpec', () => {
  const counts: Record<InstrumentModel, number> = { jp8000: 59, 'virus-b': 197, ls101: 30, la303: 8 };
  for (const [model, instrument] of Object.entries(INSTRUMENTS) as [InstrumentModel, typeof jl8000][]) {
    const { spec } = instrument;
    expect([spec.name, spec.inputs, spec.outputs]).toEqual([model, 0, 2]);
    expect(spec.params.length).toBe(counts[model]);
    expect(new Set(spec.params.map((p) => p.name)).size).toBe(spec.params.length);
    for (const p of spec.params) {
      expect(p.name).toMatch(/^[a-z][A-Za-z0-9]*$/);
      expect([p.min, p.max, p.default].every(Number.isInteger) && p.min <= p.default && p.default <= p.max).toBe(true);
      if (p.values) expect([p.min, p.values.length]).toEqual([0, p.max + 1]);
    }
  }
  expect([jl8000.spec.firmware, vaccineB.spec.firmware, ls101.spec.firmware, la303.spec.firmware]).toEqual(['bundled', 'bundled', 'bundled', 'bundled']);
});

test('a parameter travels as each instrument takes it, rounded and clamped; unknown names and NaN are refused', () => {
  expect(rows(ls101.messages('cutoff', 33.6))).toEqual([[...ls101Control('cutoff', 34)]]);
  expect(rows(ls101.messages('lfoWave', 9))).toEqual([[...ls101Control('lfoWave', 3)]]);
  expect(rows(la303.messages('waveform', 1))).toEqual([[...la303Control('waveform', 1)]]);
  // DT1 to the same byte of the upper and the lower patch (the cutoff is byte 0x29).
  const [upper, lower] = jl8000.messages('cutoffFrequency', 200);
  expect([parseDt1(upper!), parseDt1(lower!)]).toEqual([{ at: BLOCKS.upper.at + 0x29, data: [127] }, { at: BLOCKS.lower.at + 0x29, data: [127] }]);
  expect(parseDt1(jl8000.messages('keyMode', 0)[0]!)).toEqual({ at: BLOCKS.common.at + 0x10, data: [0] });
  // Page A parameter 40 (cutoff) and a page B one, as the edit buffer's parameter change.
  expect(rows(vaccineB.messages('cutoff', 70))).toEqual([[0xf0, 0x00, 0x20, 0x33, 0x01, 0x10, 0x70, 0x40, 40, 70, 0xf7]]);
  const pageB = vaccineB.spec.params.find((p) => vaccineB.messages(p.name, p.min)[0]![6] === 0x71)!;
  expect(pageB).toBeDefined();
  expect(() => ls101.messages('nope', 1)).toThrow('ls101: unknown parameter "nope"');
  expect(() => la303.messages('cutoff', NaN)).toThrow('not finite');
});

test('MIDI from a cable moves onto the instrument channel, keeps only what the device takes, and drops the rest', () => {
  const jp = jl8000.midiInput(), keep = jl8000.midiInput({ channel: 0 });
  expect(rows(jp(Uint8Array.of(0x95, 60, 100)))).toEqual([[0x90, 60, 100]]);
  expect(rows(jl8000.midiInput({ channel: 16 })([0xb2, 74, 5]))).toEqual([[0xbf, 74, 5]]);
  expect(rows(keep([0x95, 60, 100]))).toEqual([[0x95, 60, 100]]);
  for (const junk of [[], [60, 100], [0x90, 60], [0x90, 200, 1], [0xf1, 3], [0xf0, 1, 2], [0xf0, 0x90, 0xf7], [0xf8]])
    expect(jp(junk)).toEqual([]);
  expect(rows(jp([0xf0, 0x41, 1, 0xf7]))).toEqual([[0xf0, 0x41, 1, 0xf7]]);
  // The LS-101 and the LA-303 take MIDI clock and transport as their own SysEx; neither takes a program change.
  expect(ls101.midiInput()([0xf8])[0]![0]).toBe(0xf0);
  expect(la303.midiInput()([0xfa])[0]![0]).toBe(0xf0);
  expect([ls101.midiInput()([0xc0, 1]), la303.midiInput()([0xc0, 1])]).toEqual([[], []]);
  // The LA-303 retriggers an overlapping note by default and slides it on request (la303/overlap.ts).
  const retrigger = la303.midiInput(), slide = la303.midiInput({ overlap: 'slide' });
  retrigger([0x90, 36, 90]); slide([0x90, 36, 90]);
  expect(rows(retrigger([0x90, 39, 90]))).toEqual([[0x80, 36, 0], [0x90, 39, 90]]);
  expect(rows(slide([0x90, 39, 90]))).toEqual([[0x90, 39, 90]]);
  expect(() => ls101.midiInput({ channel: 17 })).toThrow('channel');
});

test('offline, a note on any channel sounds from its frame, and the render is frames + tail long', async () => {
  for (const instrument of [ls101, la303]) {
    const [left, right] = await instrument.render({ sampleRate: rate, frames: rate, tail: 0.25, assetBase, midi: [note(4800, 45, true, 5), note(24000, 45, false, 5)] });
    expect([left!.length, right!.length]).toEqual([rate * 1.25, rate * 1.25]);
    expect(peak(left!, 0, 4800)).toBeLessThan(1e-6);
    expect(peak(left!, 4800, 24000)).toBeGreaterThan(0.02);
  }
});

test('LS-101 and LA-303 start at their defaults: applying them changes nothing; another value changes the sound', async () => {
  for (const [instrument, param, other] of [[ls101, 'cutoff', 0], [la303, 'cutoff', 0]] as const) {
    const midi = [note(0, 45, true), note(36000, 45, false)];
    const defaults = Object.fromEntries(instrument.spec.params.map((p) => [p.name, p.default]));
    const [plain] = await instrument.render({ sampleRate: rate, frames: rate, assetBase, midi });
    const [given] = await instrument.render({ sampleRate: rate, frames: rate, assetBase, midi, params: defaults });
    const [moved] = await instrument.render({ sampleRate: rate, frames: rate, assetBase, midi, events: [{ frame: 0, param, value: other }] });
    expect(given).toEqual(plain!);
    expect(moved).not.toEqual(plain!);
  }
});

test('a reset event silences held notes; malformed events are refused; a long automation fits', async () => {
  const [left] = await ls101.render({ sampleRate: rate, frames: rate, assetBase, midi: [note(0, 45, true)], events: [{ frame: 12000, reset: true }] });
  expect(peak(left!, 2400, 12000)).toBeGreaterThan(0.02);
  expect(peak(left!, 36000)).toBeLessThan(0.002);
  // With channel 0 each message keeps its channel, so a reset silences all 16.
  const [kept] = await ls101.render({ sampleRate: rate, frames: rate, assetBase, channel: 0, midi: [note(0, 45, true, 9)], events: [{ frame: 12000, reset: true }] });
  expect(peak(kept!, 2400, 12000)).toBeGreaterThan(0.02);
  expect(peak(kept!, 36000)).toBeLessThan(0.002);
  await expect(ls101.render({ sampleRate: rate, frames: 128, assetBase, events: [{ frame: 0, reset: true, param: 'cutoff' } as never] })).rejects.toThrow('reset event');
  await expect(ls101.render({ sampleRate: rate, frames: 128, assetBase, events: [{ frame: NaN, param: 'cutoff', value: 1 }] })).rejects.toThrow('not a finite number');
  await expect(ls101.render({ sampleRate: rate, frames: 1.5, assetBase })).rejects.toThrow('whole number');
  // More events than the synth's queue holds (8192), spread over the render.
  const events = Array.from({ length: 12000 }, (_, i) => ({ frame: i * 4, param: 'cutoff', value: i % 128 }));
  const [automated] = await ls101.render({ sampleRate: rate, frames: rate, assetBase, midi: [note(0, 45, true)], events });
  expect(peak(automated!)).toBeGreaterThan(0.02);
});

/** The JL8000 performance bytes RQ1 reads back after `edits`, from the bundled free image. */
async function readJl8000(edits: Uint8Array[] = []) {
  const synth = await OfflineVaSynth.open({ model: 'jp8000', firmware: new Uint8Array(readFileSync(new URL('firmware/jp8000-free.bin', root))), sampleRate: rate, prerollFrames: 2 * rate, assetBase });
  try {
    for (const m of edits) synth.send(m);
    synth.render(4800);
    synth.send(rq1(BLOCKS.upper.at, 0x4a)); synth.send(rq1(BLOCKS.lower.at, 0x4a)); synth.send(rq1(BLOCKS.common.at, 0x11));
    const read: Partial<Performance> = {};
    for (let i = 0; i < 30; i++) {
      synth.render(4800);
      for (const m of messages(synth.takeMidiOut())) { const d = parseDt1(m); if (d) absorb(read, d.at, d.data); }
    }
    return read;
  } finally { synth.close(); }
}

test('JL8000: the defaults are the free image\'s power-on values, and a parameter lands in both patches', async () => {
  const start = await readJl8000();
  const offsets = (await import('../src/jl8000/params.ts')).JL8000_PARAMS;
  for (const p of offsets) expect([p.name, (p.block === 'patch' ? start.upper : start.common)![p.offset]]).toEqual([p.name, p.default]);
  const edited = await readJl8000([...jl8000.messages('cutoffFrequency', 10), ...jl8000.messages('osc2Range', 40)]);
  expect([edited.upper![0x29], edited.lower![0x29], edited.upper![0x23], edited.lower![0x23]]).toEqual([10, 10, 40, 40]);
}, 120000);

test('JL8000 renders the bundled free image without a firmware argument', async () => {
  const [left] = await jl8000.render({ sampleRate: rate, frames: rate, assetBase, midi: [note(4800, 57, true, 2), note(28800, 57, false, 2)] });
  expect(peak(left!, 0, 4800)).toBe(0);
  expect(peak(left!, 4800, 28800)).toBeGreaterThan(0.05);
}, 60000);

// The bundled free image, which open takes without a firmware argument, and the user's image when present.
const virusImages: [string, Uint8Array | undefined][] = [['the bundled free image', undefined], ...(hasVirus ? [['the user\'s image', new Uint8Array(readFileSync(virusImage))] as [string, Uint8Array]] : [])];
for (const [label, given] of virusImages) test(`Vaccine B on ${label}: a note at frame 0 sounds, initial values apply, and changes read back after a first read`, async () => {
  const firmware = given ?? new Uint8Array(readFileSync(new URL('firmware/vaccine-b-free.bin', root)));
  const midi = [note(0, 57, true, 4), note(36000, 57, false, 4)];
  const [left] = await vaccineB.render({ sampleRate: rate, frames: rate, assetBase, ...(given ? { firmware: given } : {}), midi });
  const [dark] = await vaccineB.render({ sampleRate: rate, frames: rate, assetBase, ...(given ? { firmware: given } : {}), midi, params: { cutoff: 0, cutoff2: 0 } });
  expect(peak(left!, 0, 36000)).toBeGreaterThan(0.05);
  expect(peak(dark!, 12000, 36000)).toBeLessThan(peak(left!, 12000, 36000) / 4);
  const pageB = vaccineB.spec.params.find((p) => vaccineB.messages(p.name, 0)[0]![6] === 0x71 && p.max === 127)!;
  const synth = await OfflineVaSynth.open({ model: 'virus-b', firmware, sampleRate: rate, assetBase, prerollFrames: 12000 });
  const read = () => {
    synth.send(requestSingle(0, EDIT));
    for (let i = 0; i < 20; i++) {
      synth.render(4800);
      for (const m of virusMessages(synth.takeMidiOut())) { const s = parseSingle(m); if (s?.program === EDIT) return s.data; }
    }
    return [];
  };
  try {
    synth.send(requestSingle(0, EDIT));
    for (const m of [...vaccineB.messages('cutoff', 33), ...vaccineB.messages(pageB.name, 77)]) synth.send(m);
    synth.render(9600);
    synth.takeMidiOut();
    const def = (await import('../src/virus/params.ts')).VIRUS_PARAMS.find((p) => p.name === pageB.name)!.def;
    const data = read();
    expect([data[40], data[128 + def.index]]).toEqual([33, 77]);
  } finally { synth.close(); }
}, 120000);
