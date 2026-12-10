/**
 * The page's state: the session (power, MIDI, recording, render) and the preferences in memory, and the user's patches
 * in localStorage, which the Presets view and the PATCH selector share. Why every stored and imported patch is
 * validated: a bank file or old storage may hold anything, and a bad value would reach the instrument as a control
 * change. VERIFIED: tests/ls101/site.test.ts refuses out-of-range controls and keeps only the panel's fields.
 */
import { createStore } from 'defuss-store';
import { attachPersistence } from 'defuss-store/persist';
import { createMemoryStorage, createWebStorage } from 'defuss-store/storage';
import { LS101_KEYS, isLs101Patch, type Ls101Patch } from '../../../src/ls101/protocol.ts';

export type Preset = { id: string; name: string; saved: string; patch: Ls101Patch };
export type TimedPacket = [number, number[]];
export type Take = { rate: number; start: number; end: number; seconds: number; events: TimedPacket[] };
type State = {
  status: string;
  power: 'off' | 'booting' | 'on';
  midi: 'off' | 'asking' | 'on' | 'unavailable' | 'denied';
  midiInputs: { id: string; name: string }[];
  recording: boolean;
  take: Take | null;
  render: {
    state: 'idle' | 'rendering' | 'done' | 'failed';
    progress: number;
    message: string;
    url: string;
    file: string;
  };
};
export const session = createStore<State>({
  status: 'Audio off',
  power: 'off',
  midi: 'off',
  midiInputs: [],
  recording: false,
  take: null,
  render: { state: 'idle', progress: 0, message: '', url: '', file: '' },
});
export const prefs = createStore({ midiInput: '', midiChannel: 0, octave: 0, sampleRate: 48000, tail: 2 });
export const library = createStore<{ presets: Preset[] }>({ presets: [] });
const obj = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object';
export function validPreset(x: unknown): x is Preset {
  return (
    obj(x) &&
    typeof x.id === 'string' &&
    typeof x.name === 'string' &&
    x.name.length <= 40 &&
    typeof x.saved === 'string' &&
    !Number.isNaN(Date.parse(x.saved)) &&
    isLs101Patch(x.patch)
  );
}
/** A preset with only its own fields and the panel's controls: an imported bank may carry anything else. */
export const cleanPreset = (p: Preset): Preset => ({
  id: crypto.randomUUID(),
  name: p.name,
  saved: p.saved,
  patch: Object.fromEntries(LS101_KEYS.map((k) => [k, p.patch[k]])) as Ls101Patch,
});
const storage = createWebStorage('local', { fallback: createMemoryStorage() });
attachPersistence(library, {
  key: 'defuss-ls101:patches',
  storage,
  version: 1,
  validate: (x): x is { presets: Preset[] } => obj(x) && Array.isArray(x.presets) && x.presets.every(validPreset),
});
