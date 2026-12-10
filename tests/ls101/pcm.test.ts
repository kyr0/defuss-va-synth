/**
 * The engine renders every scored case of the audio comparison bit for bit like the module that comparison qualified
 * (evidence/ls101-lemus-audio.json, evidence/ls101-pcm.json). A change to the voice, the ROM, the board or the driver
 * that alters the sound fails here and needs a new comparison against the reference. The scores come from
 * tests/ls101/reference/cases.py, the generator the comparison used, pinned by its manifest hash.
 */
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { OfflineVaSynth, ls101Patch, type Ls101Patch } from '../../src/index.ts';
import evidence from '../../evidence/ls101-pcm.json' with { type: 'json' };

type Score = { id: string; rate: number; length: number; patch: Ls101Patch; events: [number, number[]][] };
const root = new URL('../../', import.meta.url);
const manifest = execFileSync(
  'python3',
  ['-c', "import json,sys; sys.path.insert(0,'tests/ls101/reference'); from cases import with_holdouts; sys.stdout.write(json.dumps(with_holdouts(), indent=2) + '\\n')"],
  { cwd: root, encoding: 'utf8' },
);

test('the 285 scores are the ones the audio comparison rendered', () => {
  expect(createHash('sha256').update(manifest).digest('hex')).toBe(evidence.scoresSha256);
});
test('every scored case renders the qualified PCM', async () => {
  const cases = evidence.cases as Record<string, string>, differing: string[] = [];
  for (const score of JSON.parse(manifest) as Score[]) {
    const synth = await OfflineVaSynth.open({ model: 'ls101', sampleRate: score.rate, assetBase: new URL('engines/', root) });
    try {
      for (const packet of ls101Patch(score.patch)) synth.send(packet);
      synth.schedule(score.events.map(([frame, bytes]) => ({ frame, bytes: Uint8Array.from(bytes) })));
      const { left, right } = synth.render(score.length);
      const pcm = createHash('sha256').update(new Uint8Array(left.buffer, left.byteOffset, left.byteLength))
        .update(new Uint8Array(right.buffer, right.byteOffset, right.byteLength)).digest('hex');
      if (pcm !== cases[score.id]) differing.push(score.id);
    } finally {
      synth.close();
    }
  }
  expect(differing).toEqual([]);
  expect(Object.keys(cases).length).toBe(285);
}, 300_000);
