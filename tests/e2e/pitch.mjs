/**
 * Pitch and gain on the user's firmware through the installed package: held notes rendered at a host rate must
 * sound at their equal-tempered frequency (YIN), and the host rate must keep the level of the device's native rate.
 * Usage: node pitch.mjs MODEL=FLASH.bin... (run by scripts/e2e.py inside the clean consumer); prints one JSON line.
 */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { OfflineVaSynth } from 'defuss-va-synth';
import { yin, noteHz, cents, dbfs } from './yin.mjs';

const NATIVE = { jp8000: 88200, 'virus-b': 46875 };
// The Virus boots into a program transposed down an octave; Transpose (page A parameter 93, CC 93) = 64 sets 0.
const NEUTRAL = { jp8000: [], 'virus-b': [[0xb0, 93, 64]] };
const NOTES = [45, 57, 69, 81];

async function hold(model, firmware, sampleRate, note, setup = NEUTRAL[model], velocity = 100) {
  const synth = await OfflineVaSynth.open({ model, firmware, sampleRate });
  try {
    const at = s => Math.round(s * sampleRate);
    synth.schedule([...setup.map((bytes, i) => ({ frame: at(0.1) + i, bytes: Uint8Array.from(bytes) })),
      { frame: at(0.5), bytes: Uint8Array.of(0x90, note, velocity) }, { frame: at(2.5), bytes: Uint8Array.of(0x80, note, 0) }]);
    const { left, right } = synth.render(at(2.5));
    let peak = 0;
    for (const v of left) peak = Math.max(peak, Math.abs(v));
    for (const v of right) peak = Math.max(peak, Math.abs(v));
    // Steady state: 1.5 s to 2.0 s, a second after the attack.
    const steady = left.subarray(at(1.5), at(2));
    let power = 0;
    for (const v of steady) power += v * v;
    return { steady, peak, rms: Math.sqrt(power / steady.length) };
  } finally { synth.close(); }
}

const results = [], live = {};
for (const arg of process.argv.slice(2)) {
  const [model, path] = arg.split('=');
  assert.ok(model in NATIVE, `unknown model ${model}`);
  const firmware = new Uint8Array(await readFile(path));
  for (const note of NOTES) {
    const host = await hold(model, firmware, 48000, note), native = await hold(model, firmware, NATIVE[model], note);
    const { f0, aperiodicity } = yin(host.steady, 48000);
    const row = { model, note, expectedHz: +noteHz(note).toFixed(2), f0: +f0.toFixed(2), cents: +cents(f0, noteHz(note)).toFixed(1),
      aperiodicity: +aperiodicity.toFixed(3), peakDbfs: +dbfs(host.peak).toFixed(1), rmsDbfs: +dbfs(host.rms).toFixed(1),
      hostMinusNativeDb: +(dbfs(host.rms) - dbfs(native.rms)).toFixed(2) };
    results.push(row);
    assert.ok(aperiodicity < 0.2, `${model} note ${note}: no clear period (${JSON.stringify(row)})`);
    // 15 cents: well inside the smallest rate mix-up (46875 vs 48000 Hz is 41 cents), above YIN's spread on the
    // Virus's detuned low notes (observed to 8 cents).
    assert.ok(Math.abs(row.cents) <= 15, `${model} note ${note}: ${row.f0} Hz is ${row.cents} cents from ${row.expectedHz} Hz`);
    // Gain: audible, unclipped, and the 48 kHz converter keeps the native-rate level.
    assert.ok(host.peak < 1 && row.rmsDbfs > -45, `${model} note ${note}: level ${JSON.stringify(row)}`);
    assert.ok(Math.abs(row.hostMinusNativeDb) <= 0.5, `${model} note ${note}: 48 kHz level differs from native by ${row.hostMinusNativeDb} dB`);
  }
  // Reference for the browser's live check, which plays C4 at velocity 97 on program 1 (PC 0) without the setup.
  const reference = await hold(model, firmware, 48000, 60, [[0xc0, 0]], 97);
  live[model] = { f0: yin(reference.steady, 48000).f0, rmsDbfs: dbfs(reference.rms) };
}
console.log(JSON.stringify({ pitchChecked: results.length, results, live }));
