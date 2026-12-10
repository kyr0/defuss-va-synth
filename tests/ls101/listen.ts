/** A dry musical fixture for auditioning the published LS-101 with its open controller, effects or mastering. */
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  OfflineVaSynth,
  LS101_INIT,
  ls101Command,
  ls101Control,
  ls101Patch,
  ls101Pattern,
  type ScheduledMidi,
} from 'defuss-va-synth';
import { wav } from '../../demo/score.ts';

const rate = 48000,
  bpm = 126,
  stepFrames = (rate * 60) / bpm / 4;
const phrase = [41, null, 41, 53, null, 48, 41, null, 44, 44, null, 51, 48, null, 44, 39];
const steps = phrase.map((note, i) => ({ note: note===null ? null : note+12, legato: i === 3 || i === 9 || i === 12 }));
const score: ScheduledMidi[] = [];
function add(frame: number, bytes: Uint8Array) {
  score.push({ frame: Math.round(frame), bytes });
}
for (const packet of ls101Patch({
  ...LS101_INIT,
  range: 0,
  pulse: 49,
  saw: 116,
  sub: 86,
  cutoff: 48,
  resonance: 85,
  vcfEnv: 76,
  decay: 74,
  sustain: 45,
  release: 47,
  porta: 0,
  portaTime: 23,
}))
  add(0, packet);
add(0, ls101Command('clockSource', 1));
add(0, ls101Pattern(steps));
add(0, ls101Command('play'));
for (let i = 0; i < 128; i++) {
  const shape = 1 - Math.abs(i - 63.5) / 63.5;
  add(i * stepFrames, ls101Control('cutoff', Math.round(43 + 38 * shape)));
  add(i * stepFrames, ls101Command('clockEdge', 1));
  add((i + 0.58) * stepFrames, ls101Command('clockEdge', 0));
}
add(128 * stepFrames, ls101Command('releaseAll'));
const synth = await OfflineVaSynth.open({ model: 'ls101', sampleRate: rate, initialEvents: score });
try {
  const { left, right } = synth.render(Math.round(128 * stepFrames + rate * 0.4));
  const path = process.argv[2] ?? 'output/ls101-bassline.wav';
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, new Uint8Array(wav(left, right, rate, 1)));
  console.log(`${path} · ${left.length} frames at ${rate} Hz`);
} finally {
  synth.close();
}
