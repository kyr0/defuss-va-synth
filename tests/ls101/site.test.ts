/** The LS-101 site: its preset bank import keeps exactly a preset's fields and the panel's controls; its factory
 *  patches are valid panel settings that each play; the PATCH selector lists and saves patches. */
import { expect, test } from 'bun:test';
import { OfflineVaSynth } from '../../src/index.ts';
import { LS101_INIT, isLs101Patch, ls101Patch } from '../../src/ls101/protocol.ts';
import { cleanPreset, validPreset } from '../../docs/ls101/src/state.ts';
import { FACTORY } from '../../docs/ls101/src/patches.ts';
import { USER, lookup, patchGroups, saveAs } from '../../docs/ls101/src/patch-menu.tsx';

test('an imported preset keeps only its own fields and the panel controls, under a new id', () => {
  const imported = { id: 'x', name: 'Bass', saved: '2026-12-09T10:00:00.000Z', extra: 'y'.repeat(1000),
    patch: { ...LS101_INIT, cutoff: 70, foreign: 1 } };
  expect(validPreset(imported)).toBe(true);
  const clean = cleanPreset(imported);
  expect(Object.keys(clean).sort()).toEqual(['id', 'name', 'patch', 'saved']);
  expect(clean.id).not.toBe('x');
  expect(clean.patch).toEqual({ ...LS101_INIT, cutoff: 70 });
});
test('a preset with an unreadable date or an out-of-range control is refused', () => {
  const ok = { id: 'x', name: 'Bass', saved: '2026-12-09T10:00:00.000Z', patch: { ...LS101_INIT } };
  expect(validPreset({ ...ok, saved: 'yesterday' })).toBe(false);
  expect(validPreset({ ...ok, patch: { ...LS101_INIT, cutoff: 128 } })).toBe(false);
  expect(validPreset({ ...ok, name: 'n'.repeat(41) })).toBe(false);
});

test('the factory patches are valid panel settings, basses first, then the styles asked for', () => {
  const names = FACTORY.map((f) => f.name);
  expect(new Set(names).size).toBe(names.length);
  for (const f of FACTORY) {
    expect(isLs101Patch(f.patch)).toBe(true);
    expect(f.name.length).toBeLessThanOrEqual(40);
    expect(f.name.startsWith(USER)).toBe(false);
    // Our own names only: no instrument model code such as two letters and three digits.
    expect(f.name).not.toMatch(/\b[A-Z]{2}-?\d{3}\b/);
  }
  expect([...new Set(FACTORY.map((f) => f.group))]).toEqual(['Bass', 'Trance', 'Techno', 'Eurodance', 'Industrial', '90s', '00s']);
  // The page starts on the panel's initial settings, which the selector shows as its first patch.
  expect(FACTORY[0]!.patch).toEqual(LS101_INIT);
});

test('every factory patch plays an audible note below full scale', async () => {
  const s = await OfflineVaSynth.open({ model: 'ls101', sampleRate: 48000, assetBase: new URL('../../engines/', import.meta.url) });
  for (const { group, name, patch } of FACTORY) {
    for (const m of ls101Patch(patch)) s.send(m);
    s.render(4800);
    const note = group === 'Bass' ? 45 : 64;
    s.send(Uint8Array.of(0x90, note, 100));
    const { left } = s.render(24000);
    s.send(Uint8Array.of(0x80, note, 0));
    s.render(48000);
    const rms = Math.sqrt(left.reduce((a, v) => a + v * v, 0) / left.length), peak = left.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect([name, rms > 0.004]).toEqual([name, true]);
    expect([name, peak < 1]).toEqual([name, true]);
  }
  s.close();
});

test('the selector lists user patches first and finds both kinds; saving by a used name replaces that patch', () => {
  const mine = { id: 'a', name: 'Mine', saved: '2026-12-10T10:00:00.000Z', patch: { ...LS101_INIT, cutoff: 10 } };
  expect(patchGroups([]).map((g) => g.label)[0]).toBe('Bass');
  const groups = patchGroups([mine]);
  expect(groups[0]).toEqual({ label: 'My patches', entries: [{ value: USER + 'a', name: 'Mine' }] });
  expect(groups.flatMap((g) => g.entries).length).toBe(FACTORY.length + 1);
  expect(lookup(USER + 'a', [mine])?.patch.cutoff).toBe(10);
  expect(lookup('Acid squelch', [mine])?.patch.resonance).toBe(110);
  expect(lookup(USER + 'gone', [mine])).toBeUndefined();
  const replaced = saveAs([mine], 'Mine', { ...LS101_INIT, cutoff: 20 }, '2026-12-10T11:00:00.000Z', 'b');
  expect(replaced.id).toBe('a');
  expect(replaced.presets).toEqual([{ ...mine, saved: '2026-12-10T11:00:00.000Z', patch: { ...LS101_INIT, cutoff: 20 } }]);
  const added = saveAs([mine], 'Other', LS101_INIT, '2026-12-10T11:00:00.000Z', 'b');
  expect(added.presets.map((p) => p.id)).toEqual(['b', 'a']);
});
