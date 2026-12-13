import { expect, test } from 'bun:test';
import { readFirmware } from './firmware.ts';
import { fromInput, layerOf } from './midi.ts';
import { adsr, ampEdit, parameter, readPrograms, seconds, splitLevels } from './presets.ts';
import { bassline, phrase, score, songs, wav } from './score.ts';

test('one frame-timed on/off pair per scored note, at both tempo limits', () => {
  for (const bpm of [60, 136, 200]) {
    const start = 1001;
    const { events, step, frames } = score(44100, bpm, 106, start);
    expect(frames).toBe(Math.round((8 * 44100 * 60) / bpm));
    let event = 0;
    for (const [i, note] of phrase.entries()) {
      if (!note) continue;
      const on = events[event++],
        off = events[event++];
      expect(on.frame).toBe(start + Math.round(i * step));
      expect(on.bytes).toEqual(
        Uint8Array.of(0x90, note, i % 4 === 0 ? 106 : 89),
      );
      expect(off.bytes).toEqual(Uint8Array.of(0x80, note, 0));
      expect(off.frame).toBeGreaterThan(on.frame);
      expect(off.frame).toBeLessThan(start + (i + 1) * step);
    }
    expect(event).toBe(events.length);
  }
  expect(() => score(48000, 0, 100, 0)).toThrow();
});

test('export emits stereo little-endian PCM with master gain and clipping', () => {
  const data = new DataView(
    wav(Float32Array.of(2, 0.25), Float32Array.of(-2, -0.5), 48000, 0.5),
  );
  expect(data.byteLength).toBe(52);
  expect(new TextDecoder().decode(data.buffer.slice(0, 4))).toBe('RIFF');
  expect(data.getUint32(40, true)).toBe(8);
  expect(data.getUint16(22, true)).toBe(2);
  expect(data.getUint32(24, true)).toBe(48000);
  expect([44, 46, 48, 50].map((i) => data.getInt16(i, true))).toEqual([
    32767, -32768, 4096, -8192,
  ]);
});

test('firmware chooser takes a raw 512 KiB image and refuses anything else, archives included', async () => {
  const flash = new Uint8Array(512 * 1024);
  flash[12345] = 123;
  const asFile = (name: string, bytes: Uint8Array) => new File([new Uint8Array(bytes)], name);
  expect(await readFirmware(asFile('flash.bin', flash))).toEqual(flash);
  await expect(readFirmware(asFile('short.bin', flash.slice(0, 42)))).rejects.toThrow('512 KiB');
  // A ZIP of the image is smaller than the image, so it fails the size check before anything reads it.
  const zipped = Uint8Array.of(0x50, 0x4b, 3, 4, ...new Uint8Array(1000));
  await expect(readFirmware(asFile('rom.zip', zipped))).rejects.toThrow('512 KiB');
});

test('every test phrase: two bars, playable bass gates, pads that never share a key with the melody', () => {
  expect(songs[0]!.melody).toBe(phrase);
  expect(songs[0]!.bass).toBe(bassline);
  expect(new Set(songs.map((s) => s.id)).size).toBe(songs.length);
  for (const song of songs) {
    expect([song.melody.length, song.bass.length]).toEqual([32, 32]);
    for (const note of [...song.melody, ...song.bass]) expect(note === 0 || (note >= 21 && note <= 108)).toBe(true);
    // The bass gate is 1.5 steps: a bass note two steps after the previous one never cuts it short.
    const bassSteps = song.bass.flatMap((note, i) => (note ? [i] : []));
    for (let i = 1; i < bassSteps.length; i++) expect(bassSteps[i]! - bassSteps[i - 1]!).toBeGreaterThanOrEqual(2);
    for (const preset of Object.values(song.presets))
      for (const program of [preset.bass, preset.lead]) expect(program >= 1 && program <= 128).toBe(true);
    const bass = score(48000, song.bpm, 100, 0, 'bass', song);
    expect(bass.events.length).toBe(bassSteps.length * 2);
    expect(bass.frames).toBe(score(48000, song.bpm, 100, 0, 'melody', song).frames);
    const lead = score(48000, song.bpm, 100, 0, 'lead', song);
    const pad = song.pads.reduce((n, [, chord]) => n + chord.length, 0);
    expect(lead.events.length).toBe((song.melody.filter(Boolean).length + pad) * 2);
    for (const [at, chord] of song.pads) {
      expect(at % 8).toBe(0);
      const melody = song.melody.slice(at, at + 8);
      for (const note of chord) expect(melody).not.toContain(note);
    }
    const frames = lead.events.map((e) => e.frame);
    expect(frames).toEqual([...frames].sort((a, b) => a - b));
  }
  expect(() => score(48000, 120, 100, 0, 'drums' as never)).toThrow();
  expect(() => score(48000, 120, 100, 0, 'melody', { ...songs[1]! })).toThrow();
  // A preset's octave shift moves every note of the part, note-offs included; more than two octaves is refused.
  const shifted = score(48000, 120, 100, 0, 'lead', songs[1]!, 12), plain = score(48000, 120, 100, 0, 'lead', songs[1]!);
  // Every preset's shifted keys stay MIDI notes: a key above 127 would be sent as a status byte.
  for (const song of songs)
    for (const preset of Object.values(song.presets))
      for (const part of ['bass', 'lead', 'melody'] as const)
        for (const { bytes } of score(48000, song.bpm, 100, 0, part, song, (part === 'bass' ? preset.bassShift : preset.leadShift) ?? 0).events)
          expect(bytes[1]!).toBeLessThanOrEqual(127);
  expect(shifted.events.map((e) => e.bytes[1])).toEqual(plain.events.map((e) => e.bytes[1]! + 12));
  expect(() => score(48000, 120, 100, 0, 'melody', songs[0]!, 25)).toThrow();
});

test('every JL8000 split lead is polyphonic: the lead layer plays the pad chords under the melody', async () => {
  // VERIFIED (offline renders): with its mono switch on, Sup-Jup Lead cut a held note by 33.8 dB when a second note
  // started; Bread'n Butter, Euro SAW, Rave 5th and Wurly Piano 1 kept it within 0.1 dB. Skipped without the image.
  const file = Bun.file('input/jp8000.bin');
  if (!(await file.exists())) return;
  const programs = readPrograms('jp8000', new Uint8Array(await file.arrayBuffer()));
  expect(programs[59]).toMatchObject({ name: 'Sup-Jup Lead', mono: true });
  for (const song of songs) expect([song.id, programs[song.presets.jp8000.lead - 1]!.mono]).toEqual([song.id, false]);
});

test('the free firmware split leads are polyphonic and its phrase presets carry their category', async () => {
  // The bundled free image (firmware/jp8000-free.bin): each phrase's lead a poly PL preset, its bass a BS preset.
  const programs = readPrograms('jp8000', new Uint8Array(await Bun.file('firmware/jp8000-free.bin').arrayBuffer()));
  for (const song of songs) {
    const { bass, lead } = song.presets['jp8000-free'];
    expect([song.id, programs[lead - 1]!.name.slice(0, 3), programs[lead - 1]!.mono]).toEqual([song.id, 'PL ', false]);
    expect([song.id, programs[bass - 1]!.name.slice(0, 3)]).toEqual([song.id, 'BS ']);
  }
});

test('the free Virus B split leads are polyphonic and its phrase presets carry their category', async () => {
  // The bundled free image (firmware/vaccine-b-free.bin): each phrase's lead an LD or PD single of bank A with key mode
  // (single byte 94) 0, poly; its bass a BS single. VERIFIED (offline): its LD Classic, key mode 1, cut a held note's
  // fundamental by 19 dB when a fifth joined; every chosen lead kept it within 0.6 dB (demo/score.ts).
  const image = new Uint8Array(await Bun.file('firmware/vaccine-b-free.bin').arrayBuffer());
  const programs = readPrograms('virus-b', image), keyMode = (program: number) => image[0x50000 + (program - 1) * 256 + 94];
  expect([programs[44]!.name, keyMode(45)]).toEqual(['LD Classic', 1]);
  for (const song of songs) {
    const { bass, lead } = song.presets['virus-b-free'];
    expect([song.id, ['LD ', 'PD '].includes(programs[lead - 1]!.name.slice(0, 3)), keyMode(lead)]).toEqual([song.id, true, 0]);
    expect([song.id, programs[bass - 1]!.name.slice(0, 3)]).toEqual([song.id, 'BS ']);
  }
});

test('MIDI input: channel filter, omni, note-on velocity 0 and system messages', () => {
  expect(fromInput([0x93, 60, 90], 4)).toEqual(Uint8Array.of(0x90, 60, 90));
  expect(fromInput([0x93, 60, 90], 1)).toBeNull();
  expect(fromInput([0x9f, 60, 90], 0)).toEqual(Uint8Array.of(0x90, 60, 90));
  expect(fromInput([0x90, 60, 0], 0)).toEqual(Uint8Array.of(0x80, 60, 0));
  expect(fromInput([0xc5, 7], 0)).toEqual(Uint8Array.of(0xc0, 7));
  expect(fromInput([0xe0, 0, 64], 0)).toEqual(Uint8Array.of(0xe0, 0, 64));
  for (const bad of [[0xf8], [0xf0, 0x41, 0xf7], [0x90, 60], [0x40], [0x90, 0x80, 1], []])
    expect(fromInput(bad, 0)).toBeNull();
  expect([layerOf(59, 60), layerOf(60, 60)]).toEqual([0, 1]);
});

test('program tables, amp edits and the measured stage times', async () => {
  const jp = new Uint8Array(512 * 1024);
  const at = 0x562b6;              // where both JL8000 images hold patch 1 (demo/presets.ts)
  for (let n = 0; n < 128; n++) {
    const name = n ? `Patch ${n}` : "Spit'n Slide Bs ";
    for (let i = 0; i < 16; i++) jp[at + n * 0xa0 + i] = (name.padEnd(16).charCodeAt(i));
    jp[at + n * 0xa0 + 0x36] = n;
  }
  const programs = readPrograms('jp8000', jp);
  expect(programs.length).toBe(128);
  expect(programs[0]!.name).toBe("Spit'n Slide Bs");
  expect(programs[5]).toEqual({ name: 'Patch 5', amp: { attack: 5, decay: 0, sustain: 0, release: 0 }, mono: false });
  expect(readPrograms('jp8000', new Uint8Array(1024))).toEqual([]);
  const virus = new Uint8Array(512 * 1024);
  virus.set(new TextEncoder().encode('Taurus  JS'), 0x50000 + 240);
  virus[0x50000 + 61] = 37;
  expect(readPrograms('virus-b', virus)[0]).toEqual({ name: 'Taurus JS', amp: { attack: 0, decay: 0, sustain: 37, release: 0 } });
  expect(ampEdit('virus-b', 'release', 200)).toEqual(Uint8Array.of(0xb0, 63, 127));
  const dt1 = ampEdit('jp8000', 'sustain', 64);
  expect([...dt1.subarray(0, 11)]).toEqual([0xf0, 0x41, 0x10, 0x00, 0x06, 0x12, 0x01, 0x00, 0x40, 0x38, 64]);
  // Original vendor checksum: address, data and checksum add up to a multiple of 128.
  expect(dt1.subarray(6, 12).reduce((a, b) => a + b, 0) % 128).toBe(0);
  for (const model of ['jp8000', 'virus-b'] as const)
    for (const stage of ['attack', 'decay', 'release'] as const) {
      let last = 0;
      for (let v = 0; v <= 127; v++) {
        const t = seconds(model, stage, v);
        expect(t).toBeGreaterThanOrEqual(last);
        last = t;
      }
      for (let v = 0; v <= 127; v++) expect(parameter(model, stage, seconds(model, stage, v))).toBe(v);
    }
  expect(splitLevels({ bassDb: -14.8, leadDb: -16.5 })).toEqual([-2, 0]);
  expect(splitLevels({ bassDb: -23.4, leadDb: -11.7 })).toEqual([0, -12]);
  expect(adsr('virus-b', { attack: 0, decay: 64, sustain: 127, release: 64 })).toMatchObject({ sustain: 1, decay: 1.615 });
  // VERIFIED: offline renders of program change 0 on the user's images (skipped without them; `make firmware`).
  const images = { jp8000: "Spit'n Slide Bs", 'virus-b': 'Taurus JS' } as const;
  for (const [model, name] of Object.entries(images)) {
    const file = Bun.file(`input/${model}.bin`);
    if (await file.exists())
      expect(readPrograms(model as keyof typeof images, new Uint8Array(await file.arrayBuffer()))[0]!.name).toBe(name);
  }
});
