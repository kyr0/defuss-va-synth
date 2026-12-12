/**
 * Site state. The preset library and battery memory are validated at the storage and file boundary (cleanSound, bank,
 * unpackRam) before any panel or memory write reaches the board. VERIFIED: docs/la303/src/state.test.ts.
 */
import { createStore } from 'defuss-store';
import { attachPersistence } from 'defuss-store/persist';
import { createMemoryStorage, createWebStorage } from 'defuss-store/storage';
import { OVERLAPS, type Overlap } from '../../../src/la303/overlap.ts';
import { LA303_CONTROLS as CONTROLS, isLa303Patch, isLa303Step, type La303Patch, type La303Step } from '../../../src/la303/protocol.ts';

export { CONTROLS };
export type Control = (typeof CONTROLS)[number];
export type Sound = { patch: La303Patch; steps: readonly La303Step[]; bpm: number; triplet?: boolean };
export type UserSound = Sound & { id: string; name: string; saved: string };
export const session = createStore({
  status: 'Audio off', firmware: '', midi: 'off' as 'off' | 'asking' | 'on' | 'unavailable' | 'denied',
  midiInputs: [] as { id: string; name: string }[],
});
export const prefs = createStore({ midiInput: '', midiChannel: 0, overlap: 'retrigger' as Overlap });
export const library = createStore({ presets: [] as UserSound[] });
const storage = createWebStorage('local', { fallback: createMemoryStorage() });
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const int = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

/** Whitelist preset data at the storage/file boundary before sending panel or memory writes. */
export function cleanSound(value: unknown): UserSound {
  if (!record(value) || typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > 64 ||
      !isLa303Patch(value.patch) || !int(value.bpm, 40, 300) ||
      (value.triplet !== undefined && typeof value.triplet !== 'boolean') ||
      !Array.isArray(value.steps) || value.steps.length < 1 || value.steps.length > (value.triplet ? 15 : 16))
    throw new Error('Invalid LA-303 preset.');
  const patch = {} as La303Patch;
  for (const key of CONTROLS) patch[key] = value.patch[key];
  const steps = value.steps.map((raw: unknown): La303Step => {
    if (!isLa303Step(raw)) throw new Error('Invalid preset step.');
    const step: La303Step = { key: raw.key, time: raw.time ?? 'note' };
    for (const flag of ['down', 'up', 'accent', 'slide'] as const) {
      if (raw[flag]) step[flag] = true;
    }
    return step;
  });
  // Banks written before presets had ids get fresh ones; a stored preset keeps its own.
  const id = typeof value.id === 'string' && /^[\w-]{1,64}$/.test(value.id) ? value.id : crypto.randomUUID();
  const saved = typeof value.saved === 'string' && !Number.isNaN(Date.parse(value.saved)) ? value.saved : new Date().toISOString();
  return { id, name: value.name.trim(), saved, bpm: value.bpm, patch, steps, triplet: value.triplet === true };
}
export function bank(contents: unknown): UserSound[] {
  if (!record(contents) || contents.format !== 'defuss-la303-presets' || contents.version !== 1 ||
      !Array.isArray(contents.presets) || contents.presets.length > 300)
    throw new Error('Expected a version 1 LA-303 preset bank.');
  return contents.presets.map(cleanSound);
}
/** A preset replaces the one with its name, keeping that preset's id, so the selector and the Presets view follow it. */
export function mergePresets(current: readonly UserSound[], incoming: readonly UserSound[]) {
  const names = new Map(current.map(p => [p.name, p]));
  for (const p of incoming) names.set(p.name, { ...p, id: names.get(p.name)?.id ?? p.id });
  if (names.size > 300) throw new Error('The preset library holds up to 300 patches.');
  return [...names.values()];
}
attachPersistence(prefs, {
  key: 'defuss-la303:prefs', storage, version: 1,
  validate(value): value is {midiInput: string; midiChannel: number; overlap: Overlap} {
    return record(value) && typeof value.midiInput === 'string' && int(value.midiChannel, 0, 16) &&
      OVERLAPS.includes(value.overlap as Overlap);
  },
});
attachPersistence(library, {
  key: 'defuss-la303:presets', storage, version: 1,
  validate(value): value is {presets: UserSound[]} {
    if (!record(value) || !Array.isArray(value.presets) || value.presets.length > 300) return false;
    try { value.presets.forEach(cleanSound); return true; } catch { return false; }
  },
});

/** Writes to this compact disk format only contain nibbles observed on the sequencer board. */
export function packRam(ram: Uint8Array) {
  if (ram.length !== 3072 || ram.some(n => n > 15)) throw new Error('Expected 3,072 RAM nibbles.');
  return Array.from({length: 1536}, (_, i) => (ram[i * 2]! | (ram[i * 2 + 1]! << 4)).toString(16).padStart(2, '0')).join('');
}
export function unpackRam(s: unknown) {
  if (typeof s !== 'string' || !/^[0-9a-f]{3072}$/i.test(s)) throw new Error('Invalid LA-303 battery memory.');
  const ram = new Uint8Array(3072);
  for (let i = 0; i < ram.length; i += 2) {
    const b = parseInt(s.slice(i, i + 2), 16);
    ram[i] = b & 15;
    ram[i + 1] = b >> 4;
  }
  return ram;
}
export function patternAt(ram: Uint8Array, track: number, section: number, slot: number) {
  const base = 0x400 + Math.floor(track / 2) * 0x200 + section * 0x100 + slot * 16;
  const triplet = ram[base + 15] === 13;
  const steps: La303Step[] = [];
  for (let i = 0; i < (triplet ? 15 : 16); i++) {
    const key = ram[base + i]!, flags = ram[base + 128 + i]!;
    if (key === 14) break;
    steps.push({key: key <= 12 ? key : 0, time: key <= 12 ? 'note' : 'rest',
      down: !!(flags & 1), up: !!(flags & 2), accent: !!(flags & 4), slide: !!(flags & 8)});
  }
  if (!steps.length) steps.push({key:0, time:'rest'});
  return { steps, triplet };
}
