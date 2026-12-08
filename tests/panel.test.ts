import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { OfflineVaSynth } from '../src/transport/offline.ts';

// The LT-8000's front panel through the emulator's remote SysEx (manufacturer 0x7D): the firmware's display and LED
// latches come out as MIDI, buttons and pots go in. VERIFIED (scratch probe, 2026-12-06): on the original vendor v1.05 image
// and the bundled free image, button 72 toggles PERFORM/PATCH and a pot moved while EXIT is held shows its value.
const root = new URL('../', import.meta.url);
const firmware = new Uint8Array(readFileSync(new URL('firmware/jp8000-free.bin', root)));
const RATE = 44100;
const button = (code: number, down: boolean) => Uint8Array.of(0xf0, 0x7d, 2, (code >> 12) & 15, (code >> 8) & 15, (code >> 4) & 15, code & 15, down ? 1 : 0, 0xf7);
const pot = (fader: number, value: number) => Uint8Array.of(0xf0, 0x7d, 3, fader >> 4, fader & 15, (value >> 8) & 15, (value >> 4) & 15, value & 15, 0xf7);

/** The last display (16 visible characters of each 20-character line) and LED latches the MIDI carries. */
function panel(bytes: Uint8Array, last: { lcd?: string; leds?: number[] } = {}) {
  for (let at = 0; at < bytes.length; at++) {
    if (bytes[at] !== 0xf0) continue;
    const end = bytes.indexOf(0xf7, at);
    const body = bytes.subarray(at + 1, end);
    if (body[0] === 0x7d && body[1] === 1 && body.length === 42) {
      const text = String.fromCharCode(...body.subarray(2)).replace(/[^\x20-\x7e]/g, '.');
      last.lcd = text.slice(0, 16) + '|' + text.slice(20, 36);
    }
    if (body[0] === 0x7d && body[1] === 6 && body.length === 66) last.leds = Array.from({ length: 32 }, (_, r) => (body[2 + 2 * r]! << 4) | body[3 + 2 * r]!);
    at = end;
  }
  return last;
}

test('the LT-8000 panel: display and LED messages out, buttons and pots in', async () => {
  const synth = await OfflineVaSynth.open({ model: 'jp8000', firmware, sampleRate: RATE, assetBase: new URL('engines/', root) });
  try {
    const run = (seconds: number) => { synth.render(Math.round(seconds * RATE)); return synth.takeMidiOut(); };
    const boot = panel(run(4));
    expect(boot.lcd).toBeDefined();
    expect(boot.leds).toHaveLength(32);
    expect(synth.takeMidiOut()).toHaveLength(0);
    // PERFORM/PATCH: the PERFORM LED (latch 9, bit 7; jp8000-firmware-oss free/data/ui.py row 1 + 8) and line 1 change.
    synth.send(button(72, true)); const pressed = panel(run(0.2), { ...boot }); synth.send(button(72, false)); run(0.2);
    expect(pressed.lcd!.slice(0, 16)).not.toBe(boot.lcd!.slice(0, 16));
    expect(pressed.leds![9]! & 0x80).not.toBe(boot.leds![9]! & 0x80);
    // Cutoff (FaderType 21) with EXIT held: the display shows the parameter, its value following the pot.
    synth.send(button(67, true)); run(0.3);
    synth.send(pot(21, 100)); const low = panel(run(0.4), { ...pressed });
    synth.send(pot(21, 1000)); const high = panel(run(0.4), { ...low });
    synth.send(button(67, false)); run(0.3);
    expect(low.lcd).not.toBe(pressed.lcd);
    expect(high.lcd!.slice(0, 16)).toBe(low.lcd!.slice(0, 16));
    expect(high.lcd).not.toBe(low.lcd);
  } finally { synth.close(); }
}, 120000);
