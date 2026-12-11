/**
 * Write evidence/ls101-pcm.json: the PCM hash of every scored case (tests/ls101/reference/cases.py, with_holdouts)
 * rendered through engines/ls101_engine.wasm, the hashes tests/ls101/pcm.test.ts requires. Run it with bun after the
 * audio comparison (tests/ls101/reference/compare.py) qualified this module: it refuses a module the comparison did not
 * render. Usage: bun tests/ls101/reference/pcm.mjs
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { OfflineVaSynth, ls101Patch } from '../../../src/index.ts';

const root = new URL('../../../', import.meta.url);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = execFileSync('python3', ['-c',
  "import json,sys; sys.path.insert(0,'tests/ls101/reference'); from cases import with_holdouts; sys.stdout.write(json.dumps(with_holdouts(), indent=2) + '\\n')"],
{ cwd: root, encoding: 'utf8' });
const audio = JSON.parse(readFileSync(new URL('evidence/ls101-lemus-audio.json', root), 'utf8'));
const wasm = sha(readFileSync(new URL('engines/ls101_engine.wasm', root)));
if (audio.wasmSha256 !== wasm || audio.scoresSha256 !== sha(manifest))
  throw new Error('evidence/ls101-lemus-audio.json did not qualify this module and these scores: rerun compare.py');
const cases = {};
for (const score of JSON.parse(manifest)) {
  const synth = await OfflineVaSynth.open({ model: 'ls101', sampleRate: score.rate, assetBase: new URL('engines/', root) });
  try {
    for (const packet of ls101Patch(score.patch)) synth.send(packet);
    synth.schedule(score.events.map(([frame, bytes]) => ({ frame, bytes: Uint8Array.from(bytes) })));
    const { left, right } = synth.render(score.length);
    cases[score.id] = createHash('sha256').update(new Uint8Array(left.buffer, left.byteOffset, left.byteLength))
      .update(new Uint8Array(right.buffer, right.byteOffset, right.byteLength)).digest('hex');
  } finally {
    synth.close();
  }
}
const about = 'PCM of every scored case of evidence/ls101-lemus-audio.json, rendered by the module that comparison '
  + 'qualified. tests/ls101/pcm.test.ts renders the same scores (tests/ls101/reference/cases.py with_holdouts) through '
  + 'engines/ls101_engine.wasm and requires every hash.';
writeFileSync(new URL('evidence/ls101-pcm.json', root), JSON.stringify({
  schema: 1, about, qualifiedWasmSha256: wasm, scoresSha256: audio.scoresSha256,
  pcm: 'SHA-256 of the left then the right channel, float32 little-endian, OfflineVaSynth model ls101 at the score rate',
  cases,
}, null, 2) + '\n');
console.log(`${Object.keys(cases).length} cases, module ${wasm.slice(0, 16)}`);
