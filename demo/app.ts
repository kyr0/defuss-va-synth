/**
 * The demo page: firmware loading, the live rack, two keyboard layers, Web MIDI input, knobs and amp envelopes.
 * Split mode opens one VaSynth per layer instead of using the JL8000's own upper/lower performance split, so either
 * layer can be either instrument and each layer renders on its own worker like a rack module.
 * VERIFIED: the e2e split run sounded both layers on their sides of C4 (demo/browser_check.py split).
 */
import type { VaSynth } from '../src/firmware-host.ts';
import 'defuss-shadcn/dist/components/core.js';
import 'defuss-shadcn/dist/components/knob/knob.js';
import 'defuss-shadcn/dist/components/envelope/envelope.js';
import { df$ } from 'defuss-query';
import { morph } from 'defuss-morph';
import { readFirmware } from './firmware.ts';
import { BOOT, describeTake, categories, takeEnd, takeEvents, type BestOf, type Take } from './best-of.ts';
import { fromInput, layerOf } from './midi.ts';
import {
  adsr,
  ampEdit,
  parameter,
  readPrograms,
  splitLevels,
  type AmpEnvelope,
  type Program,
  type Stage,
} from './presets.ts';
import { noteKeys, noteName, score, songs, wav, type Part, type Song } from './score.ts';
import './styles.css';

type Model = 'jp8000' | 'virus-b';
type Api = { setState(name: string, config?: object): unknown };
type Shadcn = {
  knob: { value(target: HTMLElement, value?: number): number; format(name: string, fn: (value: number) => string): void };
  envelope: {
    params(target: HTMLElement, params?: object): Record<string, number> | null;
    noteOn(target: HTMLElement): void;
    noteOff(target: HTMLElement): void;
    trigger(target: HTMLElement, gate?: number): void;
    stop(target: HTMLElement): void;
  };
};
const shadcn = (globalThis as unknown as { df$: { shadcn: Shadcn } }).df$.shadcn;

const el = <T extends HTMLElement = HTMLElement>(id: string) => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
};
const input = (id: string) => el<HTMLInputElement>(id);
const button = (id: string) => el<HTMLButtonElement>(id);
const select = (id: string) => el<HTMLSelectElement>(id);
const say = (id: string, value: string) => {
  if (el(id).textContent !== value) df$(el(id)).text(value);
};
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
const assetBase = new URL('../dist/', location.href);
const model = () => select('model').value as Model;
const execution = (of: Model = model()): 'jit' | 'desktop-jit' =>
  of === 'jp8000' && select('jp-timing').value === 'desktop-jit'
    ? 'desktop-jit'
    : 'jit';
const modelName = (of: Model) => (of === 'jp8000' ? 'JL8000' : 'Virus B');
const noteSources = new Map<string, number>();
const baseMin = 24,
  baseMax = 84;
let base = 60;
let firmware: Uint8Array | undefined;
let filename = '';
// One selected image per model, so a rack or a split can mix both instruments; its program table is read once.
/** free: the image is its instrument's free firmware, whose own presets the phrases choose from (score.ts
 *  'jp8000-free', 'virus-b-free'). verified: FIRMWARE lists its hash; any other image, such as an OSS build, boots
 *  with allowUnverifiedFirmware. */
type Image = { bytes: Uint8Array; filename: string; programs: Program[]; free: boolean; verified: boolean };
const images = new Map<Model, Image>();
// Every image loaded per model, by label (the bundled free firmware, the user's own files): the Firmware select
// switches between them, and a switch while live restarts the modules with the other image (restart()).
const loaded = new Map<Model, Map<string, Image>>();
const FREE_LABEL = 'Free firmware (bundled)';
/** Each instrument's bundled free firmware in firmware/ (firmware/README.md): loaded at page start, so either plays
 *  without a file. */
const FREE_FIRMWARE: Record<Model, string> = { jp8000: 'jp8000-free.bin', 'virus-b': 'vaccine-b-free.bin' };
let phase: 'empty' | 'ready' | 'reading' | 'booting' | 'live' | 'error' =
  'empty';
let generation = 0;
let live: VaSynth | undefined;
// VERIFIED: Every rack module is its own VaSynth with its own render worker, so modules render on several cores
// (the browser check measured 2.4 to 2.8 cores for eight). live is the first module.
let rack: VaSynth[] = [];
/** Per module: the layer it plays (0, or 1 in split mode) and its instrument. */
let rackLayer: number[] = [];
let rackModel: Model[] = [];
let busy: { at: number; ms: number } | undefined;
let boot: AbortController | undefined;
let audio: AudioContext | undefined;
let volume: GainNode | undefined;
let layerGains: GainNode[] = [];
let analyser: AnalyserNode | undefined;
let exportJobs: Worker[] = [];
let sequence: { start: number; step: number; end: number } | undefined;
let highlighted = -1;
let midi: MIDIAccess | undefined;
let midiLed = 0;
/** The test phrase: its notes, tempo and the presets it loads. */
let song: Song = songs[0]!;
const trace = new Float32Array(512);

// ---- layers: 0 is the selected instrument (the whole keyboard, or the bass below the split), 1 the split's upper part
const layers = [0, 1] as const;
const suffix = (layer: number) => (layer ? '-2' : '');
const split = () => input('mode-split').checked;
const splitPoint = () => Number(input('split').value);
const programOf = (layer: number) => Number(select(`program${suffix(layer)}`).value);
/** The selected instrument's program table: both layers play the selected instrument. */
const programs = () => images.get(model())?.programs ?? [];
/** The amp envelope each layer plays now: the program's values, then the edits made on its envelope view. */
const amp: AmpEnvelope[] = layers.map(() => ({ attack: 0, decay: 0, sustain: 127, release: 0 }));
const envelope = (layer: number) => el(`env${suffix(layer)}`);
const gateOpen = [false, false];
const db = (value: number) => 10 ** (value / 20);

shadcn.knob.format('digits', (value) => String(Math.round(value)).padStart(3, '0'));
shadcn.knob.format('db', (value) => `${value < 0 ? '−' : ''}${Math.abs(Math.round(value))} dB`);
shadcn.knob.format('note', (value) => noteName(Math.round(value)));
const knob = (id: string, value?: number) => shadcn.knob.value(input(id), value);
const onKnob = (id: string, handler: (value: number, committed: boolean) => void) =>
  input(id)
    .closest('.knob')!
    .addEventListener('knob-change', (event) => {
      const { value, committed } = (event as CustomEvent<{ value: number; committed: boolean }>).detail;
      handler(value, committed);
    });

function state(next: typeof phase, detail?: string) {
  phase = next;
  const active = phase === 'live';
  const busy = phase === 'booting' || phase === 'reading';
  const supported =
    window.isSecureContext &&
    window.crossOriginIsolated &&
    typeof SharedArrayBuffer !== 'undefined' &&
    typeof AudioWorkletNode !== 'undefined';
  const titles = {
    empty: 'Load firmware',
    ready: 'Firmware selected',
    reading: 'Reading local file',
    booting: 'Starting instrument',
    live: 'Instrument ready',
    error: 'Instrument attention',
  };
  say('connection-title', titles[next]);
  el('status-led').dataset.state = next;
  say(
    'status',
    !supported
      ? 'Live audio requires localhost or HTTPS with cross-origin isolation headers.'
      : (detail ??
          (filename ? filename : `Loading the bundled free ${modelName(model())} firmware…`)),
  );
  const fixed = active || busy;
  select('model').disabled = fixed;
  select('lookahead').disabled = fixed;
  // Mode and rack size stay changeable while live: a change restarts the modules (restart()).
  select('rack').disabled = busy || split();
  for (const radio of ['mode-single', 'mode-split']) input(radio).disabled = busy;
  // A phrase loads presets; while modules boot, power() has already sent theirs.
  select('song').disabled = busy;
  el('jp-timing-control').hidden = !plan().some((m) => m.model === 'jp8000');
  select('jp-timing').disabled = fixed || exportJobs.length > 0;
  button('browse').disabled = fixed;
  select('firmware-source').disabled = busy;
  button('power').disabled = !supported || !firmware || phase === 'reading';
  say(
    'power-label',
    active ? 'Power off' : phase === 'booting' ? 'Cancel start' : 'Start audio',
  );
  button('export').disabled =
    !firmware || phase === 'reading' || phase === 'booting';
  button('phrase-play').disabled = !active;
  el('best-of').hidden = model() !== 'jp8000';
  button('best-of-play').disabled = !active || !freeImage() || !bestOf;
  if (!active && !bestOfError) say('best-of-status', freeImage() ? 'Start audio to play the best-of.' : '');
  button('panic').disabled = !active;
  input('modulation').disabled = !active;
  layerControls();
  for (const key of el('keys').querySelectorAll<HTMLButtonElement>('button'))
    key.disabled = !active;
  say(
    'scope-state',
    active ? 'Live' : phase === 'booting' ? 'Booting' : 'Standby',
  );
  say(
    'rate',
    active && audio ? `${(audio.sampleRate / 1000).toFixed(1)} kHz` : '— kHz',
  );
  if (!active) {
    say('level', '−∞ dBFS');
    say('runtime-summary', phase === 'booting' ? 'Starting' : 'Offline');
    drawScope();
    updateStats();
  }
}

/** Enable each layer's controls: programs once its image is loaded, envelopes while live, the second instrument in split mode. */
function layerControls() {
  const active = phase === 'live',
    busy = phase === 'booting' || phase === 'reading';
  el('layers').dataset.mode = split() ? 'split' : 'single';
  for (const id of ['layer-model', 'layer-model-2']) say(id, modelName(model()));
  for (const layer of layers) {
    const on = layer === 0 || split(),
      s = suffix(layer),
      program = programOf(layer),
      playing = active && on && (layer === 0 || rackLayer.includes(1)),
      choosable = on && !busy && images.has(model());
    select(`program${s}`).disabled = !choosable;
    button(`program-down${s}`).disabled = !choosable || program === 1;
    button(`program-up${s}`).disabled = !choosable || program === 128;
    input(`layer-level${s}`).disabled = !on;
    const env = envelope(layer) as HTMLElement & { api?: Api };
    const disabled = env.getAttribute('aria-disabled') === 'true';
    if (disabled === playing) env.api?.setState(playing ? 'default' : 'disabled');
    if (!on && gateOpen[layer]) gate(layer, false);
  }
  const note = noteName(splitPoint());
  say('layer-1-role', split() ? `Bass · below ${note}` : 'Whole keyboard');
  say('layer-2-role', split() ? `Lead · ${note} and up` : 'Off · choose Split');
  el('bass-steps').hidden = !split();
}

/** Show a layer's program list (names from its instrument's image) and the amp envelope the layer plays. */
function showProgram(layer: number) {
  fillPrograms(layer);
  const program = programs()[programOf(layer) - 1];
  if (!program) return;
  if (!live || applied[layer] !== programOf(layer)) amp[layer] = { ...program.amp };
  shadcn.envelope.params(envelope(layer), adsr(model(), amp[layer]!));
}
/** The program dropdown: 128 entries, numbered and named from the layer's image; rebuilt only when the names change. */
function fillPrograms(layer: number) {
  const list = select(`program${suffix(layer)}`),
    table = programs(),
    current = list.value || '1';
  const labels = Array.from(
    { length: 128 },
    (_, i) => `${String(i + 1).padStart(3, '0')}${table[i]?.name ? ` ${table[i].name}` : ''}`,
  );
  if (labels.every((label, i) => list.options[i]?.text === label)) return;
  list.replaceChildren(...labels.map((label, i) => new Option(label, String(i + 1))));
  list.value = current;
}

async function selectFile(file?: File) {
  if (!file || phase === 'live' || phase === 'booting') return;
  stopExport();
  const version = ++generation;
  state('reading', file.name);
  try {
    const bytes = await readFirmware(file);
    const { describeFirmware, FREE_JP8000_SHA256, FREE_VIRUS_B_SHA256 } = await import('../src/firmware-host.ts');
    const { model: listed, variant, sha256 } = await describeFirmware(bytes);
    if (version !== generation) return;
    // An image no release lists (an OSS build, a patched ROM) boots as the selected instrument, on request.
    const detected = listed ?? model();
    if (model() !== detected) {
      select('model').value = detected;
      resetControls();
    }
    const free = sha256 === FREE_JP8000_SHA256 || sha256 === FREE_VIRUS_B_SHA256;
    addImage(detected, listed ? file.name : `${file.name} (unverified)`, bytes, file.name, free, !!listed);
    state(
      'ready',
      listed
        ? `${file.name} · ${variant} · Local memory`
        : `${file.name} · unverified ${modelName(detected)} image, no listed release · Local memory`,
    );
  } catch (error) {
    if (version !== generation) return;
    firmware = undefined;
    filename = '';
    state('error', errorText(error));
  }
}

/** Adds an image to the model's loaded images under label and selects it. */
function addImage(of: Model, label: string, bytes: Uint8Array, name: string, free: boolean, verified: boolean) {
  if (!loaded.has(of)) loaded.set(of, new Map());
  loaded.get(of)!.set(label, { bytes, filename: name, programs: readPrograms(of, bytes), free, verified });
  useImage(of, label);
}
/** Selects one of the model's loaded images: its bytes boot the next start; for the selected instrument, its program
 *  table fills the presets (another instrument's image, such as its free firmware loading, leaves them alone). */
function useImage(of: Model, label: string) {
  const image = loaded.get(of)?.get(label);
  if (!image) return;
  images.set(of, image);
  firmwareOptions();
  if (of === model()) {
    firmware = image.bytes;
    filename = image.filename;
    loadPresets();
  }
  rackInfo();
}
/** The Firmware select lists the current model's loaded images, the selected one chosen; hidden while none. */
function firmwareOptions() {
  const choices = loaded.get(model()) ?? new Map<string, Image>();
  const list = select('firmware-source');
  list.replaceChildren(...[...choices.keys()].map((label) => new Option(label, label)));
  const current = [...choices].find(([, image]) => image === images.get(model()));
  if (current) list.value = current[0];
  el('firmware-source-control').hidden = choices.size === 0;
}
/** Fetches each instrument's bundled free firmware at page load, checks that it is the listed release, and makes it
 *  that instrument's image unless a file was chosen meanwhile: the page plays without a file, and a ROM or an OSS
 *  build is one Load .bin away. A file read started meanwhile owns the status line (generation). */
async function loadFreeFirmware() {
  const version = generation;
  state('reading', FREE_LABEL);
  try {
    const { describeFirmware, FREE_JP8000_SHA256, FREE_VIRUS_B_SHA256 } = await import('../src/firmware-host.ts');
    const hashes: Record<Model, string> = { jp8000: FREE_JP8000_SHA256, 'virus-b': FREE_VIRUS_B_SHA256 };
    await Promise.all(
      (Object.keys(FREE_FIRMWARE) as Model[]).map(async (of) => {
        const response = await fetch(new URL(`../firmware/${FREE_FIRMWARE[of]}`, location.href));
        if (!response.ok) throw new Error(`Could not load the free ${modelName(of)} firmware (${response.status})`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        const { model: listed, sha256 } = await describeFirmware(bytes);
        if (listed !== of || sha256 !== hashes[of])
          throw new Error(`The bundled free ${modelName(of)} firmware is not the listed release.`);
        const image = { bytes, filename: FREE_FIRMWARE[of], programs: readPrograms(of, bytes), free: true, verified: true };
        // First in the Firmware select, above any file loaded meanwhile.
        loaded.set(of, new Map([[FREE_LABEL, image], ...(loaded.get(of) ?? [])]));
        if (!images.has(of)) useImage(of, FREE_LABEL);
        else firmwareOptions();
      }),
    );
    if (version === generation)
      state(
        firmware ? 'ready' : 'empty',
        images.get(model()) === loaded.get(model())?.get(FREE_LABEL) ? `${FREE_LABEL} · GPL-3.0-or-later · 512 KiB` : undefined,
      );
  } catch (error) {
    if (version === generation) state('error', errorText(error));
  }
}

// ---- Best of the free firmware (best-of.ts): each take on a module of its own, booted at the first play, so the
// take's patch or performance selection leaves the keyboard's layers alone.
let bestOf: BestOf | undefined;
let bestOfError = false;
let showcase: { synth: VaSynth; gain: GainNode; ready: number } | undefined;
let playing: { take: Take; end: number } | undefined;
const freeImage = () => loaded.get('jp8000')?.get(FREE_LABEL);
const takes = () => [...(bestOf?.songs ?? []), ...(bestOf?.patterns ?? [])];
const chosenTake = () => takes().find((take) => take.id === select('best-of-take').value);

async function loadBestOf() {
  try {
    const response = await fetch(new URL('best-of.json', location.href));
    if (!response.ok) throw new Error(`Could not load the best-of (${response.status})`);
    bestOf = (await response.json()) as BestOf;
    const group = (label: string, list: Take[]) => {
      const node = document.createElement('optgroup');
      node.label = label;
      node.append(...list.map((take) => new Option(take.name, take.id)));
      return node;
    };
    select('best-of-take').replaceChildren(
      group('Demo songs', bestOf.songs),
      ...Object.entries(categories)
        .map(([key, label]) => group(label, bestOf!.patterns.filter((take) => take.category === key)))
        .filter((node) => node.children.length),
    );
    showTake();
  } catch (error) {
    bestOfError = true;
    say('best-of-status', errorText(error));
  }
  state(phase);
}
function showTake() {
  const take = chosenTake();
  say('best-of-info', take ? describeTake(take) : '');
}
async function playBestOf() {
  if (playing) {
    stopBestOf('Stopped.');
    return;
  }
  const take = chosenTake(),
    image = freeImage(),
    ctx = audio,
    out = volume,
    version = generation;
  if (!take || !image || !ctx || !out) return;
  try {
    if (!showcase) {
      button('best-of-play').disabled = true;
      say('best-of-status', 'Starting the free firmware for the best-of…');
      const { VaSynth: Instrument } = await import('../src/firmware-host.ts');
      const synth = await Instrument.open({
        model: 'jp8000',
        firmware: image.bytes.slice(),
        context: ctx,
        latencyFrames: Number(select('lookahead').value),
        assetBase,
        mode: execution('jp8000'),
      });
      if (version !== generation || audio !== ctx) {
        await synth.close();
        return;
      }
      const gain = ctx.createGain();
      gain.connect(out);
      synth.output.connect(gain);
      // VERIFIED: jl8000-firmware-oss's free/renders.ts boots 3.5 s before its first take.
      showcase = { synth, gain, ready: synth.stats().frame + Math.round(BOOT * ctx.sampleRate) };
    }
    const { synth, gain, ready } = showcase;
    const start = Math.max(synth.stats().frame + Math.ceil(ctx.sampleRate * 0.12), ready);
    gain.gain.setValueAtTime(db(take.gainDb), ctx.currentTime);
    await synth.schedule(takeEvents(take, start, ctx.sampleRate));
    playing = { take, end: takeEnd(take, start, ctx.sampleRate) };
    say('best-of-play', '■　Stop');
    say('best-of-status', `Playing ${take.name} · ${describeTake(take)}`);
  } catch (error) {
    say('best-of-status', errorText(error));
  } finally {
    button('best-of-play').disabled = phase !== 'live';
  }
}
/** Ends the take: its queued events are dropped and every channel's sound stops. */
function stopBestOf(message: string) {
  playing = undefined;
  say('best-of-play', '▶　Play');
  say('best-of-status', message);
  const synth = showcase?.synth;
  if (synth)
    void Promise.all([synth.clear(), ...Array.from({ length: 16 }, (_, c) => synth.send(Uint8Array.of(0xb0 | c, 120, 0)))]).catch(
      (error) => say('best-of-status', errorText(error)),
    );
}

/** The modules to open: the rack in single mode, one module per layer in split mode. */
function plan(): { model: Model; layer: number }[] {
  if (split()) return layers.map((layer) => ({ model: model(), layer }));
  return rackModels().map((of) => ({ model: of, layer: 0 }));
}

async function power() {
  if (phase === 'booting' || phase === 'live') {
    await shutdown();
    return;
  }
  if (!firmware) return;
  const version = ++generation;
  state('booting', `${filename} · Booting firmware in the audio worker…`);
  void enableMidi();
  let candidate: VaSynth | undefined;
  let modules: VaSynth[] = [];
  let ctx: AudioContext | undefined;
  const planned = plan();
  try {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    audio = ctx;
    await ctx.resume();
    if (version !== generation) return;
    const controller = new AbortController();
    boot = controller;
    const { VaSynth: Instrument } = await import('../src/firmware-host.ts');
    if (version !== generation) return;
    const opened = await Promise.allSettled(
      planned.map(({ model: of }) =>
        Instrument.open({
          model: of,
          firmware: images.get(of)!.bytes.slice(),
          allowUnverifiedFirmware: !images.get(of)!.verified,
          context: ctx!,
          latencyFrames: Number(select('lookahead').value),
          assetBase,
          mode: execution(of),
          signal: controller.signal,
        }),
      ),
    );
    modules = opened.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    candidate = modules[0];
    const failed = opened.find((r) => r.status === 'rejected');
    if (failed || version !== generation) {
      await Promise.all(modules.map((m) => m.close().catch(() => undefined)));
      candidate = undefined;
      if (failed) throw failed.reason;
      return;
    }
    if (boot === controller) boot = undefined;
    volume = ctx.createGain();
    volume.gain.value = masterGain();
    analyser = ctx.createAnalyser();
    analyser.fftSize = trace.length;
    volume.connect(analyser).connect(ctx.destination);
    layerGains = layers.map((layer) => {
      const node = ctx!.createGain();
      node.gain.value = db(Number(input(`layer-level${suffix(layer)}`).value));
      node.connect(volume!);
      return node;
    });
    for (const [i, module] of modules.entries()) {
      const { model: of, layer } = planned[i]!;
      module.output.connect(layerGains[layer]!);
      await module.send(Uint8Array.of(0xc0, programOf(layer) - 1));
      await module.send(Uint8Array.of(0xb0, 1, Number(input('modulation').value)));
      // VERIFIED (offline probe): the Virus B drops an edit in the program change's frame and applies one 480 frames
      // later, so the envelope edits follow the program change like the export worker sends them.
      const at = module.stats().frame + Math.ceil(ctx.sampleRate * 0.12);
      await module.schedule(edits(layer, of).map((bytes, n) => ({ frame: at + 480 * (n + 1), bytes })));
    }
    if (version !== generation) {
      await Promise.all(modules.map((m) => m.close().catch(() => undefined)));
      candidate = undefined;
      return;
    }
    rack = modules;
    applied = layers.map(programOf);
    rackLayer = planned.map((p) => p.layer);
    rackModel = planned.map((p) => p.model);
    busy = undefined;
    live = candidate;
    ctx.onstatechange = () => {
      if (audio === ctx && ctx?.state !== 'running') quiet();
    };
    state(
      'live',
      split()
        ? `${modelName(model())} · bass below ${noteName(splitPoint())} · lead above · MIDI channel 1`
        : `${filename} · MIDI channel 1`,
    );
    requestAnimationFrame(paint);
  } catch (error) {
    await Promise.all(modules.map((m) => m.close().catch(() => undefined)));
    if (version !== generation) return;
    boot = undefined;
    await ctx?.close().catch(() => undefined);
    audio = undefined;
    analyser = undefined;
    volume = undefined;
    layerGains = [];
    live = undefined;
    rack = [];
    state('error', errorText(error));
  }
}

async function shutdown() {
  ++generation;
  boot?.abort();
  boot = undefined;
  const modules = [...rack, ...(showcase ? [showcase.synth] : [])],
    ctx = audio;
  showcase = undefined;
  playing = undefined;
  say('best-of-play', '▶　Play');
  live = undefined;
  rack = [];
  rackLayer = [];
  rackModel = [];
  applied = [0, 0];
  audio = undefined;
  analyser = undefined;
  volume = undefined;
  layerGains = [];
  noteSources.clear();
  held.clear();
  for (const layer of layers) gate(layer, false);
  lightKeys();
  endSequence();
  stopExport();
  if (ctx) ctx.onstatechange = null;
  state(firmware ? 'ready' : 'empty');
  await Promise.all(modules.map((m) => m.close().catch(() => undefined)));
  if (ctx && ctx.state !== 'closed') await ctx.close().catch(() => undefined);
}

/** Send to every module, or only to those of one layer and, given `of`, of one instrument. */
function send(bytes: Uint8Array, layer?: number, of?: Model) {
  const modules = rack;
  modules.forEach((synth, i) => {
    if ((layer !== undefined && rackLayer[i] !== layer) || (of !== undefined && rackModel[i] !== of)) return;
    void synth.send(bytes).catch((error) => {
      if (modules === rack) say('phrase-status', errorText(error));
    });
  });
}
/** The amp envelope edits that take a layer's program to the values its envelope view shows. */
function edits(layer: number, of: Model): Uint8Array[] {
  const program = programs()[programOf(layer) - 1];
  if (!program || of !== model()) return [];
  return (Object.keys(amp[layer]!) as Stage[])
    .filter((stage) => amp[layer]![stage] !== program.amp[stage])
    .map((stage) => ampEdit(of, stage, amp[layer]![stage]));
}
/** The rack's modules: the selected model first, then every other loaded model in turn. */
function rackModels(): Model[] {
  const loaded = [model(), ...[...images.keys()].filter((m) => m !== model())];
  return Array.from({ length: Number(select('rack').value) }, (_, i) => loaded[i % loaded.length]!);
}
function rackInfo() {
  if (split()) {
    say('rack-info', `Split · ${modelName(model())} bass + lead · 2 render threads`);
    return;
  }
  const counts = new Map<Model, number>();
  if (images.has(model())) for (const m of rackModels()) counts.set(m, (counts.get(m) ?? 0) + 1);
  say(
    'rack-info',
    [...counts].map(([m, n]) => `${modelName(m)} ×${n}`).join(' · ') +
      (counts.size ? ` · ${[...counts.values()].reduce((a, b) => a + b)} render threads` : ''),
  );
}
/**
 * The master gain, divided by the square root of the module count: modules that play the same note at unrelated
 * phases add up about that much. VERIFIED: at a fixed -7 dB, an eight-module rack peaked at 1.03 and clipped.
 * A change of mode or rack size while live restarts the modules, and power() sets this gain
 * again, so live playback and the WAV export divide by the same module count.
 */
function masterGain() {
  return 10 ** (Number(input('gain').value) / 20) / Math.sqrt(plan().length);
}
function setProgram(layer: number, value: number) {
  fillPrograms(layer);
  select(`program${suffix(layer)}`).value = String(Math.max(1, Math.min(128, Math.round(value))));
  applyProgram(layer);
}
let applied = [0, 0];
/** Send a layer's program change while live (power() sends it at boot), and show its envelope. */
function applyProgram(layer: number) {
  const program = programOf(layer);
  // A new program change resets the engine's envelope to the program's values; the same program keeps its edits.
  showProgram(layer);
  layerControls();
  if (!live || applied[layer] === program) return;
  applied[layer] = program;
  send(Uint8Array.of(0xc0, program - 1), layer);
}
function renderKeyboard() {
  const bindings = new Map(
    [...noteKeys].map(([key, index]) => [index, key.slice(3)]),
  );
  const keys: string[] = [];
  for (let offset = 0; offset <= 24; offset++) {
    const number = base + offset,
      name = noteName(number),
      black = name.includes('♯');
    const label = bindings.get(offset) ?? '';
    keys.push(
      `<button type="button" class="key ${black ? 'black' : 'white'}" id="note-${number}" data-note="${number}" aria-label="${name}${label ? ` (key ${label})` : ''}" aria-pressed="false" ${live ? '' : 'disabled'}><span class="binding">${label}</span>${!black && offset % 12 === 0 ? `<span class="pitch">${name}</span>` : ''}</button>`,
    );
  }
  morph(el('keys'), keys.join(''));
  let whiteCount = 0;
  for (const key of el('keys').querySelectorAll<HTMLElement>('[data-note]')) {
    if (key.classList.contains('white')) whiteCount++;
    else key.style.setProperty('--x', `${(whiteCount / 15) * 100}%`);
  }
  say('octave-range', `${noteName(base)} – ${noteName(base + 24)}`);
  button('oct-down').disabled = base <= baseMin;
  button('oct-up').disabled = base >= baseMax;
  lightKeys();
}
/** Note → the layer its note-on went to, so a note-off reaches it even after the split point moved. */
const held = new Map<number, number>();
function press(source: string, note: number, velocity = Number(input('velocity').value)) {
  if (!live || noteSources.get(source) === note) return;
  release(source);
  const already = [...noteSources.values()].includes(note);
  noteSources.set(source, note);
  if (!already) {
    const layer = split() ? layerOf(note, splitPoint()) : 0;
    held.set(note, layer);
    send(Uint8Array.of(0x90, note, velocity), layer);
    gate(layer, true);
  }
  lightKeys();
}
function release(source: string) {
  const note = noteSources.get(source);
  if (note === undefined) return;
  noteSources.delete(source);
  if (![...noteSources.values()].includes(note)) {
    const layer = held.get(note) ?? 0;
    held.delete(note);
    send(Uint8Array.of(0x80, note, 0), layer);
    if (![...held.values()].includes(layer)) gate(layer, false);
  }
  lightKeys();
}
/** The envelope view follows a layer's keys: its gate is open while any of them is held. */
function gate(layer: number, open: boolean) {
  if (gateOpen[layer] === open) return;
  gateOpen[layer] = open;
  if (open) shadcn.envelope.noteOn(envelope(layer));
  else shadcn.envelope.noteOff(envelope(layer));
}
function lightKeys() {
  const notes = new Set(noteSources.values());
  const lower = split() ? splitPoint() : -1;
  for (const key of el('keys').querySelectorAll<HTMLElement>('[data-note]')) {
    const n = Number(key.dataset.note);
    const active = notes.has(n);
    if (active !== key.hasAttribute('data-active')) {
      key.toggleAttribute('data-active', active);
      key.setAttribute('aria-pressed', String(active));
    }
    if (n < lower !== key.hasAttribute('data-lower')) key.toggleAttribute('data-lower', n < lower);
    if ((n === lower) !== key.hasAttribute('data-split')) key.toggleAttribute('data-split', n === lower);
  }
}
function octave(delta: number) {
  base = Math.max(baseMin, Math.min(baseMax, base + 12 * delta));
  for (const id of noteSources.keys()) release(id);
  renderKeyboard();
}
function quiet() {
  const modules = rack;
  noteSources.clear();
  held.clear();
  for (const layer of layers) gate(layer, false);
  lightKeys();
  endSequence();
  // FIFO command delivery clears future note-ons before issuing the panic controls.
  void Promise.all(
    modules.flatMap((synth) => [
      synth.clear(),
      synth.send(Uint8Array.of(0xb0, 64, 0)),
      synth.send(Uint8Array.of(0xb0, 123, 0)),
      synth.send(Uint8Array.of(0xb0, 120, 0)),
    ]),
  ).catch((error) => {
    if (modules === rack) say('phrase-status', errorText(error));
  });
}

// ---- Web MIDI input: asked for at power on; the chosen input and channel play the keyboard
async function enableMidi() {
  const choice = select('midi-input');
  if (midi) return;
  if (!('requestMIDIAccess' in navigator)) {
    morph(choice, '<option value="">No Web MIDI in this browser</option>');
    return;
  }
  try {
    midi = await navigator.requestMIDIAccess();
    midi.onstatechange = listInputs;
    listInputs();
  } catch (error) {
    morph(choice, `<option value="">MIDI not allowed</option>`);
    choice.title = errorText(error);
  }
}
function listInputs() {
  if (!midi) return;
  const choice = select('midi-input'),
    previous = choice.value;
  const inputs = [...midi.inputs.values()].filter((port) => port.state === 'connected');
  const escape = (text: string) =>
    text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  morph(
    choice,
    inputs.length
      ? `<option value="">All inputs</option>${inputs.map((port) => `<option value="${escape(port.id)}">${escape(port.name || port.id)}</option>`).join('')}`
      : '<option value="">No MIDI inputs</option>',
  );
  choice.value = inputs.some((port) => port.id === previous) ? previous : '';
  choice.disabled = !inputs.length;
  for (const port of midi.inputs.values()) port.onmidimessage = (event) => onMidi(port, event);
}
function onMidi(port: MIDIInput, event: MIDIMessageEvent) {
  const wanted = select('midi-input').value;
  if (!live || !event.data || (wanted && port.id !== wanted)) return;
  const message = fromInput(event.data, Number(select('midi-channel').value));
  if (!message) return;
  el('midi-led').dataset.on = '';
  clearTimeout(midiLed);
  midiLed = window.setTimeout(() => el('midi-led').removeAttribute('data-on'), 120);
  const [status, data1, data2] = message;
  if (status === 0x90) press(`midi:${data1}`, data1!, data2!);
  else if (status === 0x80) release(`midi:${data1}`);
  else if (status === 0xb0 && data1 === 1) knob('modulation', data2!);
  else if (status === 0xc0) {
    if (!split()) setProgram(0, data1! + 1);
  } else send(message);
}

function tempo() {
  const n = Number(input('tempo').value);
  if (!Number.isInteger(n) || n < 60 || n > 200)
    throw new Error('Choose a tempo between 60 and 200 BPM.');
  return n;
}
function endSequence() {
  sequence = undefined;
  highlighted = -1;
  for (const row of ['steps', 'bass-steps'])
    for (const step of el(row).children) step.removeAttribute('data-current');
  say('phrase-play', '▶　Play phrase');
}
/** The part of the test phrase a module plays: the melody in single mode; bass below the split, lead above it. */
const partOf = (layer: number): Part => (!split() ? 'melody' : layer ? 'lead' : 'bass');
/** The phrase's presets for the selected instrument and image: the free firmware's own on a free image. */
function presetOf(of: Song) {
  return of.presets[images.get(model())?.free ? (`${model()}-free` as const) : model()];
}
/** The phrase's octave shift for a part on the selected instrument's preset (score.ts Preset). */
const shiftOf = (of: Song, part: Part) => {
  const preset = presetOf(of);
  return (part === 'bass' ? preset.bassShift : preset.leadShift) ?? 0;
};
async function playPhrase() {
  if (sequence) {
    quiet();
    say('phrase-status', 'Stopped.');
    return;
  }
  const synth = live,
    modules = rack;
  if (!audio || !synth) return;
  try {
    const bpm = tempo();
    // Each module counts its own frames; the phrase starts at the same audible time on all of them.
    const lead = Math.ceil(audio.sampleRate * 0.12);
    const plans = modules.map((m, i) =>
      score(
        audio!.sampleRate,
        bpm,
        Number(input('velocity').value),
        m.stats().frame + lead,
        partOf(rackLayer[i]!),
        song,
        shiftOf(song, partOf(rackLayer[i]!)),
      ),
    );
    const start = synth.stats().frame + lead,
      pattern = plans[0]!;
    sequence = { start, step: pattern.step, end: start + pattern.frames };
    say('phrase-play', '■　Stop phrase');
    await Promise.all(modules.map((m, i) => m.schedule(plans[i]!.events)));
    if (synth === live && sequence)
      say(
        'phrase-status',
        split()
          ? `Playing two bars · bass and lead · ${song.key} · ${bpm} BPM`
          : `Playing two bars · ${song.key} · ${bpm} BPM`,
      );
  } catch (error) {
    endSequence();
    say('phrase-status', errorText(error));
  }
}
function drawScope() {
  const canvas = el<HTMLCanvasElement>('scope'),
    context = canvas.getContext('2d');
  if (!context) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.round(canvas.clientWidth * ratio)),
    height = Math.max(1, Math.round(canvas.clientHeight * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.clearRect(0, 0, width, height);
  context.lineWidth = ratio;
  context.strokeStyle = '#344436';
  context.beginPath();
  for (let i = 0; i < 9; i++) {
    const x = (i * width) / 8;
    context.moveTo(x, 0);
    context.lineTo(x, height);
  }
  for (let i = 1; i <= 3; i++) {
    const y = (i * height) / 4;
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.stroke();
  if (analyser) analyser.getFloatTimeDomainData(trace);
  else trace.fill(0);
  let peak = 0;
  context.beginPath();
  context.strokeStyle = '#c1e39b';
  context.lineWidth = 1.35 * ratio;
  for (let i = 0; i < trace.length; i++) {
    const sample = trace[i]!;
    peak = Math.max(peak, Math.abs(sample));
    const x = (i / (trace.length - 1)) * width,
      y = height * (0.5 - sample * 0.46);
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();
  say(
    'level',
    peak > 0.00001 ? `${(20 * Math.log10(peak)).toFixed(1)} dBFS` : '−∞ dBFS',
  );
}
/** Rack totals. Render load sums the workers' busy time per wall second; above 1 it needs more than one core. */
function rackMetrics(): [string, number | undefined][] {
  if (!rack.length) return [];
  const all = rack.map((m) => m.stats()),
    ms = all.reduce((sum, s) => sum + (s.renderBusyMs ?? 0), 0),
    at = performance.now();
  const load = busy && at > busy.at ? (ms - busy.ms) / (at - busy.at) : undefined;
  busy = { at, ms };
  return [
    ['Rack modules', rack.length],
    ['Rack underruns', all.reduce((sum, s) => sum + (s.underruns ?? 0), 0)],
    ['Rack render load (cores)', load === undefined ? undefined : Math.round(load * 100) / 100],
  ];
}
function updateStats() {
  const stats = live?.stats();
  const safe = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? String(value) : '—';
  const metrics = [
    ['JIT enabled', stats?.jitEnabled],
    ['JIT modules compiled', stats?.jitModules],
    ...(model() === 'jp8000'
      ? [
          ['Desktop timing enabled', stats?.desktopTiming],
          ['JIT frames', stats?.jitCompiledFrames],
          ['Interpreter fallback frames', stats?.jitFallbackFrames],
        ]
      : [
          ['JIT guest instructions', stats?.jitCompiledInstructions],
          ['Interpreter guest instructions', stats?.jitInterpreterInstructions],
        ]),
    ['Production frame', stats?.frame],
    ['Producer p99 upper bound (µs)', stats?.producerP99UpperUs],
    ['Timed worklet quanta', stats?.timedWorkletQuanta],
    [
      'Worklet p99 upper bound (µs)',
      stats?.timedWorkletQuanta ? stats.workletP99UpperUs : undefined,
    ],
    ['Buffered frames', stats?.bufferedFrames],
    ['Queued events', stats?.queuedEvents],
    ['Late events', stats?.lateEvents],
    ['Underruns', stats?.underruns],
    ['Underrun frames', stats?.underrunFrames],
    ['Worklet output frames', stats?.outputFrames],
    ...rackMetrics(),
  ];
  morph(
    el('metrics'),
    metrics
      .map(([key, value]) => `<dt>${key}</dt><dd>${safe(value)}</dd>`)
      .join(''),
  );
  if (stats)
    say(
      'runtime-summary',
      `Live · ${safe(stats.bufferedFrames)} buffered frames`,
    );
}
let lastDraw = 0,
  lastStats = 0;
function paint(timestamp: number) {
  if (!live) return;
  const failed = [...rack, ...(showcase ? [showcase.synth] : [])].find((m) => m.failure);
  if (failed) {
    const message = failed.failure!.message;
    void shutdown();
    state('error', message);
    return;
  }
  if (timestamp - lastDraw >= 32) {
    drawScope();
    lastDraw = timestamp;
  }
  if (timestamp - lastStats >= 500) {
    updateStats();
    lastStats = timestamp;
  }
  if (playing && showcase) {
    const stats = showcase.synth.stats();
    if (stats.frame - stats.bufferedFrames >= playing.end) stopBestOf(`${playing.take.name} complete.`);
  }
  if (sequence) {
    const stats = live.stats(),
      audible = stats.frame - stats.bufferedFrames;
    const step = Math.floor((audible - sequence.start) / sequence.step);
    if (audible >= sequence.end) {
      endSequence();
      say('phrase-status', 'Phrase complete.');
    } else if (step >= 0 && step !== highlighted) {
      for (const row of ['steps', 'bass-steps']) {
        el(row).children[highlighted]?.removeAttribute('data-current');
        el(row).children[step]?.setAttribute('data-current', '');
      }
      highlighted = step;
      // The envelope views play the scored notes as they sound.
      const seconds = sequence.step / (audio?.sampleRate ?? 48000);
      if (split()) {
        if (song.bass[step]) shadcn.envelope.trigger(envelope(0), 1.5 * seconds);
        if (song.melody[step]) shadcn.envelope.trigger(envelope(1), 0.76 * seconds);
      } else if (song.melody[step]) shadcn.envelope.trigger(envelope(0), 0.76 * seconds);
    }
  }
  requestAnimationFrame(paint);
}

function stopExport() {
  if (!exportJobs.length) return;
  for (const job of exportJobs) job.terminate();
  exportJobs = [];
  say('export', 'Export WAV');
  select('jp-timing').disabled = phase === 'live' || phase === 'booting';
}
function exportWav() {
  if (exportJobs.length) {
    stopExport();
    say('phrase-status', 'Export cancelled.');
    return;
  }
  if (!firmware) return;
  try {
    const bpm = tempo(),
      chosen = song,
      modules = plan(),
      gain = masterGain();
    // One offline engine per module, each in its own worker, mixed here with its layer's level.
    const parts: { left: Float32Array; right: Float32Array }[] = [],
      progress = modules.map(() => 0);
    select('jp-timing').disabled = true;
    say('export', 'Cancel export');
    say('phrase-status', 'Opening the offline engine…');
    const jobs = modules.map(({ model: of, layer }, index) => {
      const worker = new Worker(new URL('./render-worker.js', location.href), { type: 'module' });
      worker.onmessage = ({ data }) => {
        if (!exportJobs.includes(worker)) return;
        if (data.error) {
          stopExport();
          say('phrase-status', String(data.error));
          return;
        }
        if (typeof data.progress === 'number') {
          progress[index] = data.progress;
          say('phrase-status', `Rendering ${Math.round((progress.reduce((a, b) => a + b) / modules.length) * 100)}%`);
          return;
        }
        parts[index] = { left: new Float32Array(data.left), right: new Float32Array(data.right) };
        if (parts.filter(Boolean).length < modules.length) return;
        const length = Math.max(...parts.map((p) => p.left.length)),
          left = new Float32Array(length),
          right = new Float32Array(length);
        parts.forEach((part, i) => {
          const level = db(Number(input(`layer-level${suffix(modules[i]!.layer)}`).value));
          for (let n = 0; n < part.left.length; n++) {
            left[n] += part.left[n]! * level;
            right[n] += part.right[n]! * level;
          }
        });
        const url = URL.createObjectURL(new Blob([wav(left, right, 48000, gain)], { type: 'audio/wav' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `${chosen.id}-${split() ? 'split' : modules.length > 1 ? 'rack' : model()}-${bpm}bpm.wav`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        stopExport();
        say('phrase-status', 'Exported stereo WAV · 48 kHz / 16-bit.');
      };
      worker.onerror = (event) => {
        stopExport();
        say('phrase-status', event.message || 'The export worker stopped.');
      };
      const copy = images.get(of)!.bytes.slice();
      worker.postMessage(
        {
          model: of,
          mode: execution(of),
          firmware: copy,
          allowUnverified: !images.get(of)!.verified,
          assetBase: assetBase.href,
          sampleRate: 48000,
          bpm,
          velocity: Number(input('velocity').value),
          program: programOf(layer),
          modulation: Number(input('modulation').value),
          part: partOf(layer),
          song: chosen.id,
          shift: shiftOf(chosen, partOf(layer)),
          edits: edits(layer, of),
        },
        [copy.buffer],
      );
      return worker;
    });
    exportJobs = jobs;
  } catch (error) {
    stopExport();
    say('phrase-status', errorText(error));
  }
}

/** Single plays the selected instrument on the whole keyboard; Split puts its bass below the split point and its lead above. */
function changeMode() {
  loadPresets();
  if (split()) centerKeyboard();
  else {
    // Single mode starts the keyboard at middle C, as the page did before Split became the default.
    base = 60;
    renderKeyboard();
  }
  rackInfo();
  state(phase);
}
/**
 * Load the phrase's presets for the selected instrument: its lead in single mode; in split mode its bass and lead,
 * with layer levels that give both parts the same RMS.
 */
function loadPresets() {
  const preset = presetOf(song);
  if (split()) {
    setProgram(0, preset.bass);
    setProgram(1, preset.lead);
    splitLevels(preset).forEach((level, layer) => knob(`layer-level${suffix(layer)}`, level));
  } else {
    setProgram(0, preset.lead);
    knob('layer-level', 0);
  }
  showProgram(1);
}
/** Choose the test phrase: its steps, tempo and presets. */
function chooseSong(id: string) {
  song = songs.find((s) => s.id === id) ?? songs[0]!;
  if (sequence) {
    quiet();
    say('phrase-status', 'Stopped.');
  }
  input('tempo').value = String(song.bpm);
  say('song-info', `${song.style} · ${song.key}`);
  el('steps').setAttribute('aria-label', `Two-bar ${song.key} test phrase in sixteenth notes`);
  stepRow('steps', song.melody);
  stepRow('bass-steps', song.bass);
  if (images.has(model())) loadPresets();
}
/** Keep the split point inside the two-octave keyboard: the octave below it starts the keys. */
function centerKeyboard() {
  base = Math.max(baseMin, Math.min(baseMax, 12 * Math.floor(splitPoint() / 12) - 12));
  renderKeyboard();
}

for (const [id, handler] of Object.entries({
  browse: () => input('firmware').click(),
  power,
  'best-of-play': playBestOf,
  export: exportWav,
  panic: quiet,
  'phrase-play': playPhrase,
  'program-up': () => setProgram(0, programOf(0) + 1),
  'program-down': () => setProgram(0, programOf(0) - 1),
  'program-up-2': () => setProgram(1, programOf(1) + 1),
  'program-down-2': () => setProgram(1, programOf(1) - 1),
  'oct-up': () => octave(1),
  'oct-down': () => octave(-1),
}))
  df$(button(id)).on('click', () => {
    void handler();
  });
input('firmware').addEventListener('change', () => {
  const file = input('firmware').files?.[0];
  input('firmware').value = '';
  void selectFile(file);
});
function resetControls() {
  loadPresets();
  knob('modulation', 0);
  say(
    'model-info',
    model() === 'jp8000' ? 'Original vendor / JE-8086' : 'Access / Osirus',
  );
}
select('model').addEventListener('change', () => {
  ++generation;
  stopExport();
  const image = images.get(model());
  firmware = image?.bytes;
  filename = image?.filename ?? '';
  firmwareOptions();
  resetControls();
  rackInfo();
  state(firmware ? 'ready' : 'empty');
});
select('firmware-source').addEventListener('change', () => {
  ++generation;
  stopExport();
  useImage(model(), select('firmware-source').value);
  if (phase === 'live') void restart();
  else state(firmware ? 'ready' : 'empty');
});
/** Mode and rack size decide which modules run, so a change while live restarts them. */
async function restart() {
  if (phase !== 'live') return;
  await shutdown();
  await power();
}
for (const radio of ['mode-single', 'mode-split'])
  input(radio).addEventListener('change', () => {
    changeMode();
    void restart();
  });
select('rack').addEventListener('change', () => {
  rackInfo();
  void restart();
});
select('midi-channel').innerHTML +=
  Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
const zone = el('dropzone');
zone.addEventListener('dragover', (event) => {
  event.preventDefault();
  if (phase !== 'live' && phase !== 'booting') zone.dataset.drag = '';
});
zone.addEventListener('dragleave', (event) => {
  if (
    !(event.relatedTarget instanceof Node) ||
    !zone.contains(event.relatedTarget)
  )
    zone.removeAttribute('data-drag');
});
zone.addEventListener('drop', (event) => {
  event.preventDefault();
  zone.removeAttribute('data-drag');
  void selectFile(event.dataTransfer?.files[0]);
});
for (const layer of layers) {
  select(`program${suffix(layer)}`).addEventListener('change', () => applyProgram(layer));
  onKnob(`layer-level${suffix(layer)}`, (value) => {
    if (audio && layerGains[layer]) layerGains[layer].gain.setTargetAtTime(db(value), audio.currentTime, 0.01);
  });
  envelope(layer).addEventListener('envelope-change', (event) => {
    const { params, handle } = (event as CustomEvent<{ params: Record<string, number>; handle: string | null }>).detail;
    // Only the stages the dragged handle moves are converted: the others keep their exact parameter values.
    const stages = ({ attack: ['attack'], decay: ['decay', 'sustain'], release: ['release'] } as Record<string, Stage[]>)[
      handle ?? ''
    ];
    if (!stages || !live) return;
    const of = model();
    for (const stage of stages) {
      const value =
        stage === 'sustain' ? Math.round(params.sustain! * 127) : parameter(of, stage, params[stage]!);
      if (value === amp[layer]![stage]) continue;
      amp[layer]![stage] = value;
      // The values come from this instrument's time table; a mixed rack's other modules keep their program.
      send(ampEdit(of, stage, value), layer, of);
    }
  });
}
onKnob('modulation', (value) => send(Uint8Array.of(0xb0, 1, Math.round(value))));
onKnob('gain', () => {
  if (audio && volume) volume.gain.setTargetAtTime(masterGain(), audio.currentTime, 0.01);
});
onKnob('split', () => {
  if (split()) centerKeyboard();
  layerControls();
  rackInfo();
});
const keys = el('keys');
keys.addEventListener('pointerdown', (event) => {
  const key = (event.target as Element).closest<HTMLButtonElement>(
    '[data-note]',
  );
  if (!key || key.disabled || event.button !== 0) return;
  event.preventDefault();
  key.focus({ preventScroll: true });
  key.setPointerCapture(event.pointerId);
  press(`pointer:${event.pointerId}`, Number(key.dataset.note));
});
for (const type of [
  'pointerup',
  'pointercancel',
  'lostpointercapture',
] as const)
  keys.addEventListener(type, (event) => release(`pointer:${event.pointerId}`));
window.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement | null;
  if (
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    target?.matches('input,select,textarea,[contenteditable=true],[role=slider]')
  )
    return;
  if (event.code === 'Escape') {
    quiet();
    return;
  }
  if (event.repeat) return;
  if (event.code === 'KeyZ' || event.code === 'KeyX') {
    event.preventDefault();
    octave(event.code === 'KeyZ' ? -1 : 1);
    return;
  }
  if (!live) return;
  const index = noteKeys.get(event.code);
  if (index !== undefined) {
    event.preventDefault();
    press(`key:${event.code}`, base + index);
  } else if (
    (event.code === 'Space' || event.code === 'Enter') &&
    target?.dataset.note !== undefined
  ) {
    event.preventDefault();
    press(`key:${event.code}`, Number(target.dataset.note));
  }
});
window.addEventListener('keyup', (event) => release(`key:${event.code}`));
window.addEventListener('blur', quiet);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) quiet();
});
window.addEventListener('pagehide', () => {
  void shutdown();
});
window.addEventListener('resize', () => {
  if (!live) drawScope();
});
/** A row of step cells, each as high as its note within the row's range. */
function stepRow(id: string, notes: readonly number[]) {
  const sounding = notes.filter(Boolean),
    low = Math.min(...sounding),
    span = Math.max(1, Math.max(...sounding) - low);
  morph(
    el(id),
    notes
      .map(
        (note, index) =>
          `<span class="step" title="Step ${index + 1} · ${note ? noteName(note) : 'Rest'}"><i></i></span>`,
      )
      .join(''),
  );
  notes.forEach((note, index) =>
    (el(id).children[index] as HTMLElement).style.setProperty(
      '--level',
      note ? `${30 + ((note - low) / span) * 70}%` : '0%',
    ),
  );
}
for (const s of songs) select('song').append(new Option(s.title, s.id));
select('song').addEventListener('change', () => chooseSong(select('song').value));
select('best-of-take').addEventListener('change', showTake);
chooseSong(songs[0]!.id);
// Split is the default mode: the keyboard starts an octave below its split point.
if (split()) centerKeyboard();
else renderKeyboard();
state('empty');
void loadFreeFirmware();
void loadBestOf();
