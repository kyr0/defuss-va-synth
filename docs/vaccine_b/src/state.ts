import { createStore } from 'defuss-store';
import { attachPersistence } from 'defuss-store/persist';
import { createMemoryStorage, createWebStorage } from 'defuss-store/storage';
import { NAME_LENGTH } from '../../../src/virus/protocol.ts';

/** Preferences and the preset library live in this browser's localStorage, validated on every read and write; the
 *  session (power, patch, MIDI, recording, render) lives in memory. VERIFIED: browser_check.py stores a preset and
 *  reads it back from localStorage. */
/** `midiInput`: '' listens to every input, 'off' to none, anything else to that input's id (docs/shared/midi.tsx). */
export type Prefs = { volume: number; midiInput: string; midiChannel: number; octave: number; sampleRate: number; tail: number };
/** A user preset: the 256 bytes of a single as the edit buffer held them. */
export type Preset = { id: string; name: string; saved: string; single: number[] };
/** A recorded take: the single it starts from and every message the page sent, with its time in seconds. */
export type Take = { single: number[]; events: [number, number[]][]; seconds: number };
export type Patch = { bank: number; program: number; name: string };
export type SessionState = {
  power: 'off' | 'booting' | 'on' | 'failed';
  status: string;
  firmware: string;
  patch: Patch | null;
  midi: 'off' | 'asking' | 'on' | 'unavailable' | 'denied';
  midiInputs: { id: string; name: string }[];
  recording: boolean;
  take: Take | null;
  render: { state: 'idle' | 'rendering' | 'done' | 'failed'; progress: number; message: string; url: string; file: string };
};

const integer = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isSingle = (v: unknown): v is number[] => Array.isArray(v) && v.length === 256 && v.every((x) => integer(x, 0, 127));
const isPrefs = (v: unknown): v is Prefs =>
  record(v) && integer(v.volume, 0, 127) && typeof v.midiInput === 'string' && integer(v.midiChannel, 0, 16) && integer(v.octave, -3, 3) &&
  [44100, 48000, 96000].includes(v.sampleRate as number) && integer(v.tail, 0, 30);
const isLibrary = (v: unknown): v is { presets: Preset[] } =>
  record(v) && Array.isArray(v.presets) && v.presets.every((p) => record(p) && typeof p.id === 'string' && typeof p.name === 'string' && p.name.length <= NAME_LENGTH && typeof p.saved === 'string' && isSingle(p.single));

const storage = createWebStorage('local', { fallback: createMemoryStorage() });
const persist = <T>(store: ReturnType<typeof createStore<T>>, key: string, validate: (v: unknown) => v is T) =>
  attachPersistence(store, { key, storage, version: 1, validate, onError: (f) => console.warn(new Date().toISOString(), 'WARN', 'storage', `operation=${f.operation}`) });

export const prefs = createStore<Prefs>({ volume: 96, midiInput: '', midiChannel: 0, octave: 0, sampleRate: 48000, tail: 3 });
persist(prefs, 'defuss-vaccine-b:prefs', isPrefs);
export const library = createStore<{ presets: Preset[] }>({ presets: [] });
persist(library, 'defuss-vaccine-b:presets', isLibrary);
export const session = createStore<SessionState>({
  power: 'off', status: '', firmware: '', patch: null, midi: 'off', midiInputs: [], recording: false, take: null,
  render: { state: 'idle', progress: 0, message: '', url: '', file: '' },
});
