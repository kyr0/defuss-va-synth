/** Render every score through the distributed offline factory at integer output frames. */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { OfflineVaSynth, ls101Patch } from '../../../dist/index.js';

const [manifest, destination] = process.argv.slice(2);
for (const score of JSON.parse(await readFile(manifest, 'utf8'))) {
  const synth = await OfflineVaSynth.open({model:'ls101',sampleRate:score.rate});
  try {
    for (const packet of ls101Patch(score.patch)) synth.send(packet);
    synth.schedule(score.events.map(([frame, bytes]) => ({frame, bytes: Uint8Array.from(bytes)})));
    const {left} = synth.render(score.length);
    await writeFile(join(destination, score.id + '.f32'), Buffer.from(left.buffer,left.byteOffset,left.byteLength));
  } finally { synth.close(); }
}
