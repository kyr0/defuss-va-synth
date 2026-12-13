/**
 * The four instruments as producers, in the shape defuss-audio-processors gives its processors (its src/processor.ts
 * Processor: spec, render, live; src/spec.ts ParamSpec, ParamEvent, ResetEvent; MIDI cables as bytes plus a
 * performance.now() time in ms). A host that plays those processors plays these the same way: MIDI and parameters by
 * name in, stereo out, live or offline. The types repeat that package's shapes rather than import them, so neither
 * package depends on the other.
 * Why a facade over VaSynth rather than a Wasm module in that package's rack: the JL8000 and the Vaccine B emulate their
 * CPUs in a Worker of their own, which the rack's single AudioWorklet node cannot host; an AudioNode, frame-stamped MIDI
 * and parameters by name are what both packages already share.
 * A parameter is MIDI underneath (Instrument.messages): a CC on the LS-101, a panel SysEx on the LA-303, a DT1 on the
 * JL8000, a parameter change on the Vaccine B.
 * VERIFIED: tests/instrument.test.ts renders every model offline; tests/instrument/browser_check.py plays the packed
 * library live in Chromium.
 */
import { BLOCKS, absorb, messages as jl8000Messages, parseDt1, rq1, type Performance } from './jl8000/protocol.ts';
import { JL8000_PARAMS, jl8000ParamMessages } from './jl8000/params.ts';
import { createOverlap, type Overlap } from './la303/overlap.ts';
import { LA303_CONTROLS, la303Control, la303Midi, type La303Control } from './la303/protocol.ts';
import { LS101_KEYS, LS101_PANEL, ls101Control, ls101Midi, type Ls101Parameter } from './ls101/protocol.ts';
import { OfflineVaSynth, VaSynth } from './synth.ts';
import type { ScheduledMidi } from './transport/events.ts';
import { EDIT, messages as virusMessages, parseSingle, requestSingle } from './virus/protocol.ts';
import { VIRUS_PARAMS, virusOffset, virusParamMessages } from './virus/params.ts';

export type InstrumentModel = 'jp8000' | 'virus-b' | 'ls101' | 'la303';

/** One parameter, as defuss-audio-processors' ParamSpec: whole numbers from min to max; `values` names them from 0. */
export interface InstrumentParam {
  readonly name: string;
  /** The instrument's own name for it, for a host's label. */
  readonly label: string;
  /** The value the instrument has after open, except on the Vaccine B (see VIRUS_PARAMS): a neutral reset value. */
  readonly default: number;
  readonly min: number;
  readonly max: number;
  readonly unit?: string;
  readonly values?: readonly string[];
}

export interface InstrumentSpec {
  readonly name: InstrumentModel;
  readonly label: string;
  /** A generator: no audio input, a stereo output. */
  readonly inputs: 0;
  readonly outputs: 2;
  readonly params: readonly InstrumentParam[];
  /** 'bundled': the package carries a free firmware the model boots with; 'required': pass the user's own. */
  readonly firmware: 'bundled' | 'required';
}

/** A parameter change on an output frame, as defuss-audio-processors' ParamEvent. */
export interface InstrumentParamEvent {
  readonly frame: number;
  readonly param: string;
  readonly value: number;
  readonly reset?: never;
}
/** Every note off and every sound off (CC 123 and 120) on a frame, as defuss-audio-processors' ResetEvent: on the
 *  instrument's channel, or on all 16 with `channel: 0`. */
export interface InstrumentResetEvent {
  readonly frame: number;
  readonly reset: true;
  readonly param?: never;
  readonly value?: never;
}

export interface MidiInputOptions {
  /** The channel the instrument hears, 1-16 (default 1): each channel message moves onto it, so notes on any channel
   *  play. 0 keeps every message on its own channel. */
  channel?: number;
  /** LA-303: what a note that starts while another sounds does (la303/overlap.ts, default 'retrigger'). */
  overlap?: Overlap;
}

interface OpenOptions extends MidiInputOptions {
  /** Initial values by name. Those not given keep the instrument's own (their defaults, but on the Vaccine B). */
  params?: Readonly<Record<string, number>>;
  /** The user's firmware: optional on the JL8000 and the Vaccine B (default: each one's bundled free image) and the
   *  LA-303 (a 2,048-byte controller image). */
  firmware?: Uint8Array;
  /** Where the engines are, as for VaSynth (default: next to the bundle). */
  assetBase?: URL;
}

export interface InstrumentRenderOptions extends OpenOptions {
  sampleRate: number;
  /** Frames rendered before the tail. */
  frames: number;
  /** Seconds rendered after `frames`, for a release. */
  tail?: number;
  /** Parameter changes and resets: a frame rounds to the nearest one, one before 0 applies at the first frame, and
   *  events on one frame apply in array order, before that frame's MIDI. */
  events?: readonly (InstrumentParamEvent | InstrumentResetEvent)[];
  /** Whole MIDI messages on output frames (Web MIDI's bytes: channel messages, SysEx and real-time bytes). */
  midi?: readonly ScheduledMidi[];
}

export interface InstrumentLiveOptions extends OpenOptions {
  latencyFrames?: number;
  signal?: AbortSignal;
  bootTimeoutMs?: number;
}

export interface LiveInstrument {
  /** The instrument's stereo output; connect it to the graph. */
  readonly node: AudioNode;
  /** The synth underneath, for its whole API (stats, schedule). Set MIDI listeners on `onmidiout` here instead of the
   *  synth's, which values() needs. */
  readonly synth: VaSynth;
  /** Plays one whole MIDI message, as a Web MIDI output's send(): `time` in ms on performance.now()'s clock, omitted or
   *  0 (or in the past) for now. A message the instrument does not take is dropped. */
  receive(data: ArrayLike<number>, time?: number): void;
  /** Sets a parameter, rounded and clamped to its range, now or at `time` (as receive). Throws for an unknown name or a
   *  value that is not finite. */
  set(name: string, value: number, time?: number): void;
  /** Every parameter's value now: read from the instrument (JL8000, Vaccine B; the JL8000 answers a request after
   *  210-360 ms) or as set (LS-101, LA-303, whose open applies every default). */
  values(): Promise<Record<string, number>>;
  /** Called with the MIDI the instrument sends (whole messages). */
  onmidiout: ((bytes: Uint8Array) => void) | undefined;
  /** The first error a delivery met, else the synth's. */
  readonly failure: Error | undefined;
  close(): Promise<void>;
}

export interface Instrument {
  readonly spec: InstrumentSpec;
  /** The MIDI that sets parameter `name` to `value` (rounded, clamped). */
  messages(name: string, value: number): Uint8Array[];
  /** Turns one whole MIDI message from a cable into what the instrument takes (none, one, or several). */
  midiInput(options?: MidiInputOptions): (data: ArrayLike<number>) => Uint8Array[];
  /** Renders through a fresh instrument, [left, right], frames + tail long; works in browsers, Node and Bun. */
  render(options: InstrumentRenderOptions): Promise<Float32Array[]>;
  /** Plays on `context`, as VaSynth.open does (a cross-origin-isolated page). */
  live(context: AudioContext, options?: InstrumentLiveOptions): Promise<LiveInstrument>;
}

/** What a model adds to the common facade. */
interface Model {
  label: string;
  firmware: 'bundled' | 'required';
  params: readonly InstrumentParam[];
  encode(name: string, value: number): Uint8Array[];
  /** Applies every default at open, so `default` is the value the instrument starts with. */
  applyDefaults: boolean;
  /** Real-time bytes (F8 FA FB FC) as the device takes them, or null. */
  realtime(data: ArrayLike<number>): Uint8Array | null;
  /** Narrows a channel message to those the device takes. */
  channel(message: Uint8Array): Uint8Array | null;
  /** The parameter a CC sets, and its value, for a model whose values() follows the MIDI it hears. */
  controller?(cc: number, value: number): [string, number] | null;
  reader?(): Reader;
  /** Asks for a read at open, before any parameter is set (see the Vaccine B's entry). */
  primeRead?: boolean;
  prerollSeconds: number;
}

/** Reads every parameter back from the instrument: send `requests`, feed it MIDI out until `result` is not null. */
interface Reader {
  requests: Uint8Array[];
  take(bytes: Uint8Array): void;
  result(): Record<string, number> | null;
}

const plain = ({ name, label, min, max, default: d, values }: InstrumentParam): InstrumentParam =>
  ({ name, label, min, max, default: d, ...(values ? { values } : {}) });

const LS101_PARAMS: InstrumentParam[] = LS101_KEYS.map((key) => {
  const p = LS101_PANEL[key], n = p.choices.length;
  return { name: key, label: `${p.group} ${p.label.toLowerCase()}`, min: 0, max: n ? n - 1 : 127, default: p.initial, ...(n ? { values: p.choices } : {}) };
});
const LS101_CC = new Map(LS101_KEYS.map((key) => [LS101_PANEL[key].cc, key]));

/** The circuit's knobs as the engine holds them at power-on (vendor/lemus-tb303/voice.h Controls: half turns, volume
 *  0.7), on the nearest whole step; tune 64 is concert pitch (native/la303/engine/engine.cpp setControl). */
const LA303_DEFAULTS: Record<La303Control, number> = { tune: 64, cutoff: 64, resonance: 64, envMod: 64, decay: 64, accent: 64, volume: 89, waveform: 0 };
const LA303_LABELS: Record<La303Control, string> = { tune: 'Tuning', cutoff: 'Cut off freq', resonance: 'Resonance', envMod: 'Env mod', decay: 'Decay', accent: 'Accent', volume: 'Volume', waveform: 'Waveform' };
const LA303_PARAMS: InstrumentParam[] = LA303_CONTROLS.map((name) => ({
  name, label: LA303_LABELS[name], min: 0, max: name === 'waveform' ? 1 : 127, default: LA303_DEFAULTS[name],
  ...(name === 'waveform' ? { values: ['saw', 'square'] } : {}),
}));
/** The CCs native/la303/engine/engine.cpp maps onto the knobs. */
const LA303_CC = new Map<number, La303Control>([[104, 'tune'], [74, 'cutoff'], [71, 'resonance'], [12, 'envMod'], [13, 'decay'], [75, 'decay'], [16, 'accent'], [7, 'volume'], [11, 'volume']]);

const channelMessage = (message: Uint8Array) => message;

const MODELS: Record<InstrumentModel, Model> = {
  jp8000: {
    label: 'defuss JL8000', firmware: 'bundled', params: JL8000_PARAMS.map(plain), applyDefaults: false, prerollSeconds: 2,
    encode: (name, value) => jl8000ParamMessages(JL8000_PARAMS.find((p) => p.name === name)!, value),
    // VERIFIED: vendor/gearmulator's MIDI input drops every byte F1-FF outside SysEx (.vae/MEMORY.md).
    realtime: () => null,
    channel: channelMessage,
    reader: () => {
      const read: Partial<Performance> = {};
      return {
        requests: [rq1(BLOCKS.upper.at, 0x4a), rq1(BLOCKS.common.at, 0x11)],
        take(bytes) {
          for (const m of jl8000Messages(bytes)) {
            const d = parseDt1(m);
            if (d) absorb(read, d.at, d.data);
          }
        },
        result() {
          const out: Record<string, number> = {};
          for (const p of JL8000_PARAMS) {
            const v = (p.block === 'patch' ? read.upper : read.common)?.[p.offset];
            if (v === undefined || v < 0) return null;
            out[p.name] = v;
          }
          return out;
        },
      };
    },
  },
  // VERIFIED (offline probes 2026-12-12): a note at frame 0 after open is lost, one at 0.1 s sounds, and a parameter
  // change from 0.1 s on changes the sound. A change sent before the first edit-buffer request never shows in a read,
  // the first or a later one; changes after it do, even ones sent in the same block as the request. So the facade boots
  // 0.25 s and asks for a read at open, before it sets anything.
  'virus-b': {
    label: 'defuss Vaccine B', firmware: 'bundled', params: VIRUS_PARAMS.map(plain), applyDefaults: false, prerollSeconds: 0.25, primeRead: true,
    encode: (name, value) => virusParamMessages(VIRUS_PARAMS.find((p) => p.name === name)!, value),
    realtime: () => null,
    channel: channelMessage,
    reader: () => {
      let data: number[] | null = null;
      return {
        requests: [requestSingle(0, EDIT)],
        take(bytes) {
          for (const m of virusMessages(bytes)) {
            const single = parseSingle(m);
            if (single && single.bank === 0 && single.program === EDIT) data = single.data;
          }
        },
        result: () => (data ? Object.fromEntries(VIRUS_PARAMS.map((p) => [p.name, data![virusOffset(p.def)]!])) : null),
      };
    },
  },
  ls101: {
    label: 'defuss LS-101', firmware: 'bundled', params: LS101_PARAMS, applyDefaults: true, prerollSeconds: 0,
    encode: (name, value) => [ls101Control(name as Ls101Parameter, value)],
    realtime: (data) => ls101Midi(data),
    channel: (message) => ls101Midi(message),
    controller(cc, value) {
      const key = LS101_CC.get(cc);
      if (!key) return null;
      const n = LS101_PANEL[key].choices.length;
      return [key, n ? Math.round((value * (n - 1)) / 127) : value];
    },
  },
  la303: {
    label: 'defuss LA-303', firmware: 'bundled', params: LA303_PARAMS, applyDefaults: true, prerollSeconds: 0,
    encode: (name, value) => [la303Control(name as La303Control, value)],
    realtime: (data) => la303Midi(data),
    channel: (message) => la303Midi(message),
    controller(cc, value) {
      const name = LA303_CC.get(cc);
      return name ? [name, value] : null;
    },
  },
};

const FREE_JP8000 = new URL('../firmware/jp8000-free.bin', import.meta.url);
/** The Vaccine B's default since the package bundles a free image for it (firmware/README.md), as for the JL8000. */
const FREE_VIRUS_B = new URL('../firmware/vaccine-b-free.bin', import.meta.url);

/** The bytes at a URL: read from disk for file: URLs (Node, Bun), fetched otherwise. */
async function bytesAt(url: URL): Promise<Uint8Array> {
  if (url.protocol === 'file:') {
    const fs = globalThis.process?.getBuiltinModule?.('node:fs/promises') as typeof import('node:fs/promises') | undefined;
    if (!fs) throw new Error(`${url.href}: file: URLs need Node >= 22.3 or Bun`);
    return new Uint8Array(await fs.readFile(url));
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url.href}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function firmwareFor(model: InstrumentModel, given: Uint8Array | undefined): Promise<Uint8Array | undefined> {
  if (given !== undefined) return Promise.resolve(given);
  if (model === 'virus-b') return bytesAt(FREE_VIRUS_B);
  return model === 'jp8000' ? bytesAt(FREE_JP8000) : Promise.resolve(undefined);
}

function define(name: InstrumentModel): Instrument {
  const model = MODELS[name];
  const byName = new Map(model.params.map((p) => [p.name, p]));
  const spec: InstrumentSpec = { name, label: model.label, inputs: 0, outputs: 2, params: model.params, firmware: model.firmware };

  /** A parameter's value as the instrument takes it; throws for an unknown name or a value that is not finite. */
  function valueOf(param: string, value: number): number {
    const p = byName.get(param);
    if (!p) throw new RangeError(`${name}: unknown parameter "${param}"`);
    if (!Number.isFinite(value)) throw new RangeError(`${name}.${param}: value ${value} is not finite`);
    return Math.min(p.max, Math.max(p.min, Math.round(value)));
  }
  const messages = (param: string, value: number) => model.encode(param, valueOf(param, value));
  /** Every default with the given values over them, or only the given values. */
  const initial = (params: Readonly<Record<string, number>> = {}): [string, number][] => {
    const given = Object.entries(params).map(([k, v]): [string, number] => [k, valueOf(k, v)]);
    if (!model.applyDefaults) return given;
    const all = new Map(model.params.map((p): [string, number] => [p.name, p.default]));
    for (const [k, v] of given) all.set(k, v);
    return [...all];
  };
  /** All notes off and all sound off on the instrument's channel, or on all 16 when it keeps each message's own. */
  const panic = (channel: number) => (channel ? [channel - 1] : [...Array(16).keys()])
    .flatMap((c) => [Uint8Array.of(0xb0 | c, 123, 0), Uint8Array.of(0xb0 | c, 120, 0)]);

  function midiInput(options: MidiInputOptions = {}) {
    const channel = options.channel ?? 1;
    if (!Number.isInteger(channel) || channel < 0 || channel > 16) throw new RangeError(`${name}: channel ${channel} is not 0-16`);
    if (options.overlap !== undefined && options.overlap !== 'retrigger' && options.overlap !== 'slide')
      throw new RangeError(`${name}: overlap is 'retrigger' or 'slide'`);
    const overlap = name === 'la303' ? createOverlap(() => options.overlap ?? 'retrigger') : null;
    return (data: ArrayLike<number>): Uint8Array[] => {
      const status = data[0];
      if (status === undefined || status < 0x80) return [];
      if (status === 0xf0) {
        const last = data.length - 1;
        if (last < 1 || data[last] !== 0xf7) return [];
        for (let i = 1; i < last; i++) if (data[i]! >= 0x80) return [];
        return [Uint8Array.from(data)];
      }
      if (status >= 0xf8) {
        const m = data.length === 1 ? model.realtime(data) : null;
        return m ? [m] : [];
      }
      if (status >= 0xf0) return [];
      if (data.length !== ((status & 0xe0) === 0xc0 ? 2 : 3)) return [];
      for (let i = 1; i < data.length; i++) if (data[i]! >= 0x80) return [];
      const message = Uint8Array.from(data);
      if (channel) message[0] = (status & 0xf0) | (channel - 1);
      const taken = model.channel(message);
      if (!taken) return [];
      return overlap ? overlap(taken) : [taken];
    };
  }

  async function render(options: InstrumentRenderOptions): Promise<Float32Array[]> {
    const { sampleRate, frames } = options, tail = options.tail ?? 0;
    if (!Number.isSafeInteger(frames) || frames < 0) throw new RangeError(`${name}: frames must be a whole number of at least 0`);
    if (!(tail >= 0 && Number.isFinite(tail))) throw new RangeError(`${name}: tail must be at least 0 seconds`);
    const input = midiInput(options), channel = options.channel ?? 1;
    // Rank orders one frame's entries: the initial values, then events in array order, then MIDI.
    type Entry = { frame: number; rank: number; order: number; bytes: Uint8Array };
    const entries: Entry[] = [];
    const at = (frame: number) => {
      if (!Number.isFinite(frame)) throw new RangeError(`${name}: event frame ${frame} is not a finite number`);
      return Math.max(0, Math.round(frame));
    };
    let order = 0;
    for (const [k, v] of initial(options.params)) for (const bytes of model.encode(k, v)) entries.push({ frame: 0, rank: 0, order: order++, bytes });
    for (const e of options.events ?? []) {
      const frame = at(e.frame);
      if (e.reset === undefined) {
        for (const bytes of messages(e.param, e.value)) entries.push({ frame, rank: 1, order: order++, bytes });
      } else {
        if (e.reset !== true || e.param !== undefined || e.value !== undefined)
          throw new RangeError(`${name}: a reset event is { frame, reset: true }, without param or value`);
        for (const bytes of panic(channel)) entries.push({ frame, rank: 1, order: order++, bytes });
      }
    }
    // The LA-303's overlap filter remembers the notes it let through, so MIDI goes through the input in frame order.
    const midi = (options.midi ?? []).map((m, i) => ({ frame: at(m.frame), i, bytes: m.bytes })).sort((a, b) => a.frame - b.frame || a.i - b.i);
    for (const m of midi) for (const bytes of input(m.bytes)) entries.push({ frame: m.frame, rank: 2, order: order++, bytes });
    entries.sort((a, b) => a.frame - b.frame || a.rank - b.rank || a.order - b.order);

    const firmware = await firmwareFor(name, options.firmware);
    const synth = await OfflineVaSynth.open({
      model: name, sampleRate, prerollFrames: Math.round(model.prerollSeconds * sampleRate),
      ...(firmware ? { firmware } : {}), ...(options.assetBase ? { assetBase: options.assetBase } : {}),
    } as Parameters<typeof OfflineVaSynth.open>[0]);
    try {
      const total = frames + Math.round(tail * sampleRate);
      const left = new Float32Array(total), right = new Float32Array(total);
      // Each block's events are queued just before it, so a long automation never fills the synth's event queue.
      let next = 0;
      for (let from = 0; from < total; from += 128) {
        const n = Math.min(128, total - from), batch: ScheduledMidi[] = [];
        while (next < entries.length && entries[next]!.frame < from + n) batch.push(entries[next++]!);
        if (batch.length) synth.schedule(batch);
        synth.renderInto(left.subarray(from), right.subarray(from), n);
      }
      return [left, right];
    } finally {
      synth.close();
    }
  }

  async function live(context: AudioContext, options: InstrumentLiveOptions = {}): Promise<LiveInstrument> {
    const input = midiInput(options), start = initial(options.params);
    const firmware = await firmwareFor(name, options.firmware);
    const synth = await VaSynth.open({
      model: name, context, ...(firmware ? { firmware } : {}),
      ...(options.assetBase ? { assetBase: options.assetBase } : {}),
      ...(options.latencyFrames === undefined ? {} : { latencyFrames: options.latencyFrames }),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.bootTimeoutMs === undefined ? {} : { bootTimeoutMs: options.bootTimeoutMs }),
      prerollFrames: Math.round(model.prerollSeconds * context.sampleRate),
    } as Parameters<typeof VaSynth.open>[0]);
    const tracked = model.reader ? null : Object.fromEntries(model.params.map((p) => [p.name, p.default]));
    let failure: Error | undefined, listener: ((bytes: Uint8Array) => void) | undefined, reading: Reader | null = null;
    let queue: Promise<unknown> = Promise.resolve();
    const failed = (error: unknown) => { failure ??= error instanceof Error ? error : new Error(String(error)); };
    synth.onmidiout = (bytes) => { reading?.take(bytes); listener?.(bytes); };
    /** The context time a performance.now() time is heard at (getOutputTimestamp's pair while the context runs). */
    const contextTime = (ms: number) => {
      const stamp = context.getOutputTimestamp?.();
      if (stamp?.performanceTime && stamp.contextTime !== undefined) return stamp.contextTime + (ms - stamp.performanceTime) / 1000;
      return context.currentTime + (ms - performance.now()) / 1000;
    };
    const deliver = (out: Uint8Array[], time?: number) => {
      if (!out.length) return;
      const when = time && time > 0 ? contextTime(time) : 0;
      if (when > context.currentTime) synth.scheduleTimed(out.map((bytes) => ({ time: when, bytes }))).catch(failed);
      else for (const bytes of out) synth.send(bytes).catch(failed);
    };
    const track = (bytes: Uint8Array) => {
      if (!tracked || !model.controller || (bytes[0]! & 0xf0) !== 0xb0) return;
      const hit = model.controller(bytes[1]!, bytes[2]!);
      if (hit) tracked[hit[0]] = hit[1];
    };
    /** Sends a reader's requests now and resolves with its result (5 s at most). */
    const begin = (reader: Reader) => new Promise<Record<string, number>>((resolve, reject) => {
      reading = reader;
      const started = performance.now();
      const poll = () => {
        const result = reader.result();
        if (result) { reading = null; resolve(result); return; }
        if (synth.failure || performance.now() - started > 5000) {
          reading = null;
          reject(synth.failure ?? new Error(`${name}: the instrument did not answer the parameter request`));
          return;
        }
        setTimeout(poll, 20);
      };
      Promise.all(reader.requests.map((bytes) => synth.send(bytes))).then(poll, (error) => { reading = null; reject(error); });
    });
    /** Every parameter read back from the instrument; one read at a time, so replies pair with their requests. */
    const read = () => {
      const next = queue.then(() => begin(model.reader!()));
      queue = next.catch(() => undefined);
      return next;
    };
    // The priming request goes out before the initial values, so the instrument's reads include them; its reply is
    // not awaited (a suspended context renders nothing), but a values() call waits for it.
    if (model.primeRead) queue = begin(model.reader!()).catch(() => undefined);
    try {
      await Promise.all(start.flatMap(([k, v]) => {
        if (tracked) tracked[k] = v;
        return model.encode(k, v).map((bytes) => synth.send(bytes));
      }));
    } catch (error) {
      await synth.close();
      throw error;
    }
    return {
      node: synth.output, synth,
      get onmidiout() { return listener; },
      set onmidiout(f) { listener = f; },
      get failure() { return failure ?? synth.failure; },
      receive(data, time) {
        const out = input(data);
        for (const bytes of out) track(bytes);
        deliver(out, time);
      },
      set(param, value, time) {
        const v = valueOf(param, value);
        if (tracked) tracked[param] = v;
        deliver(model.encode(param, v), time);
      },
      values: () => (tracked ? Promise.resolve({ ...tracked }) : read()),
      close: () => synth.close(),
    };
  }

  return { spec, messages, midiInput, render, live };
}

export const jl8000 = define('jp8000');
export const vaccineB = define('virus-b');
export const ls101 = define('ls101');
export const la303 = define('la303');
/** Every instrument by model name, the names VaSynth.open takes. */
export const INSTRUMENTS: Readonly<Record<InstrumentModel, Instrument>> = { jp8000: jl8000, 'virus-b': vaccineB, ls101, la303 };
