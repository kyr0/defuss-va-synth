/**
 * The site's readouts are the engine's own laws: docs/ls101/src/readouts.json must equal what engines/ls101_engine.wasm
 * computes (ls_readout), so a recalibrated engine needs `node scripts/ls101-readouts.mjs`. The panel formats them.
 */
import { expect, test } from 'bun:test';
import table from '../../docs/ls101/src/readouts.json' with { type: 'json' };
import { readout } from '../../docs/ls101/src/panel.tsx';
import { READOUT_KEYS, readouts } from '../../scripts/ls101-readouts.mjs';

test('readouts.json equals the engine calibration at every position', async () => {
  const engine = await readouts();
  for (const key of READOUT_KEYS) expect((table as Record<string, number[]>)[key]).toEqual(engine[key]);
});
test('the panel prints each control in its unit', () => {
  // VERIFIED: the reference's filter self-oscillates at 212.05 Hz at cutoff 64 (evidence/ls101-lemus-audio.json, selfosc-64).
  expect(readout('cutoff', 64)).toBe('≈212 Hz');
  expect(readout('cutoff', 127)).toBe('≈14.7 kHz');
  expect(readout('lfoRate', 24)).toBe('1.14 Hz');
  expect(readout('tune', 96)).toBe('33 ct');
  expect(readout('bendVco', 127)).toBe('17.8 st');
  expect(readout('attack', 0)).toBe('≈1 ms');
  expect(readout('decay', 127)).toBe('≈12.67 s');
  expect(readout('saw', 64)).toBe('50%');
});
