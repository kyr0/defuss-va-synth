// Replays the exact same event stream as voice.cpp using the shipped WebAssembly exports.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [wasm, stimulus, destination] = process.argv.slice(2);
const program = await WebAssembly.compile(await readFile(wasm));
for (const { id, rate, events } of JSON.parse(await readFile(stimulus, 'utf8'))) {
  const { exports: core } = await WebAssembly.instantiate(program, {});
  core._initialize();
  if (!core.la_init(rate)) throw Error('Unsupported rate '+rate);
  const clips = [];
  for (const [op,a,b] of events) {
    if (op === 0) core.la_control(a,b);
    else if (op === 1) core.la_midi(0x90,a,b);
    else if (op === 2) core.la_midi(0x80,a,0);
    else if (op === 3) core.la_midi(0xb0,64,b);
    else if (op === 4) core.la_midi(0xb0,123,0);
    else if (op === 5) {
      let remaining = a;
      while (remaining > 0) {
        const n = Math.min(128, remaining);
        const pcm = new Float32Array(core.memory.buffer, core.la_render(n), n);
        clips.push(Buffer.from(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)));
        remaining -= n;
      }
    } else throw Error('Unrecognized stimulus '+op);
  }
  await writeFile(join(destination,id+'.f32'), Buffer.concat(clips));
}
