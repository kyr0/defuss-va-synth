// SPDX-License-Identifier: GPL-3.0-only
// A fresh stock instrument plays each recording's score through its published WASM API.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [wasmFile, scoreFile, destination] = process.argv.slice(2);
const rate = 44100;
const module = new WebAssembly.Module(readFileSync(wasmFile));
const { exports: engine } = new WebAssembly.Instance(module);
engine._initialize();
if (!engine.la_init(rate)) throw new Error('LA-303 initialization failed');

function render(seconds, keep = false) {
  const frames = Math.round(seconds * rate);
  const samples = keep ? new Float32Array(frames) : undefined;
  for (let cursor = 0; cursor < frames; cursor += 128) {
    const count = Math.min(128, frames - cursor);
    const ptr = engine.la_render(count);
    if (!ptr) throw new Error('LA-303 render failed');
    if (samples) samples.set(new Float32Array(engine.memory.buffer, ptr, count), cursor);
  }
  return samples;
}

for (const note of JSON.parse(readFileSync(scoreFile, 'utf8'))) {
  note.controls.forEach((value, index) => engine.la_control(index, value));
  render(note.wait);
  engine.la_midi(0x90, note.pitch, note.velocity);
  writeFileSync(join(destination, `${note.id}.f32`), render(note.gate, true));
  engine.la_midi(0x80, note.pitch, 0);
}
