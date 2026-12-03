import { expect, test } from 'bun:test';
import { zipSync } from 'fflate';
import { readFirmware } from './firmware.ts';
import { phrase, score, wav } from './score.ts';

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

test('firmware chooser handles archive metadata and rejects ambiguous or truncated flash', async () => {
  const flash = new Uint8Array(512 * 1024);
  flash[12345] = 123;
  const asFile = (name: string, bytes: Uint8Array) =>
    new File([new Uint8Array(bytes)], name);
  expect(await readFirmware(asFile('flash.bin', flash))).toEqual(flash);
  const wrapped = zipSync({
    'metadata.txt': Uint8Array.of(1),
    '__MACOSX/._flash.bin': flash,
    'dir/FLASH.BIN': flash,
  });
  expect(await readFirmware(asFile('rom.zip', wrapped))).toEqual(flash);
  const ambiguous = zipSync({ 'a.bin': flash, 'b.rom': flash });
  await expect(readFirmware(asFile('two.zip', ambiguous))).rejects.toThrow(
    'multiple firmware',
  );
  await expect(
    readFirmware(asFile('short.bin', flash.slice(0, 42))),
  ).rejects.toThrow('512 KiB');
});
