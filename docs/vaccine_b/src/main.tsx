/**
 * The Vaccine B page: it renders the components once (the instrument, the views) and wires the panel to the patch and
 * the display. Kept as glue over small modules that hold the logic (protocol, params, rules, engine, state, takes) and
 * the components (panel, views, and docs/shared for what both sites have); the LCD is the JL8000 site's, given this
 * instrument's colours. Why the panel is rendered once and then updated in place: defuss-shadcn adds each knob's dial
 * to the rendered knob, which a later morph of that markup would remove.
 * VERIFIED: browser_check.py drives every view and the panel on the running firmware.
 */
import './styles.css';
import 'defuss-shadcn/dist/components/core.js';
import 'defuss-shadcn/dist/components/knob/knob.js';
import { Reactive, morph } from 'defuss-morph';
import { createStore } from 'defuss-store';
import { describeFirmware } from '../../../src/index.ts';
import { fromInput } from '../../../demo/midi.ts';
import { createKeyboard, createLever } from '../../shared/keyboard.tsx';
import { createMidiInput } from '../../shared/midi.tsx';
import { FirmwareSetup, Footer, Header, NotFound, PresetsView, RenderView, View, renderMessage, renderTake, startRouter, type PresetActions } from '../../shared/site.tsx';
import { Lcd } from '../../jl8000/src/lcd.ts';
import { VaccineB, assetBase } from './engine.ts';
import { freeFirmwareUrl, readFirmware, userFirmware } from './firmware.ts';
import { Face, Instrument } from './panel.tsx';
import { VALUE_LISTS } from '../../../src/virus/param-table.ts';
import { offset, pageOf, param, valueText, type ParamDef } from './params.ts';
import { BANK_NAMES, BANKS, EDIT, bankSelect, messages, nameOf, paramChange, parseSingle, programChange, singleDump } from '../../../src/virus/protocol.ts';
import { AMOUNTS, MENUS, definableTarget, lamp, paramLines, targets, type Ui } from './rules.ts';
import { isSingle, library, prefs, session, type Preset } from './state.ts';
import { Recorder } from './takes.ts';
import { GuideView, PatchesView, PlayView, type PatchList } from './views.tsx';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const knobs = () => (globalThis as unknown as { df$: { shadcn: { knob: { value(el: HTMLElement, v?: number): number } } } }).df$.shadcn.knob;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

type Firmware = { bytes: Uint8Array; name: string; verified: boolean };
let vb: VaccineB | undefined, context: AudioContext | undefined, firmware: Firmware | undefined;
/** The edit buffer as the page last read or wrote it: what the knobs, the LEDs and the display show. */
let single: number[] | undefined;
let recorder: Recorder | undefined;
const status = (text: string) => session.set('status', text);
const send = (bytes: Uint8Array) => { void vb?.send(bytes).catch((e) => status(String(e))); };

// ---- what the panel is doing: a menu open, an LFO amount being edited, SHAPE at WAVE, or the store page ----
const ui: Ui = { power: false, menu: null, amount: null };
let menuIndex = 0;
let waveShape: 'lfo1' | 'lfo2' | null = null;
let storing: { bank: number; program: number } | null = null;
/** What VALUE (the knob and −/+) edits; null in the patch display, where −/+ select programs. */
function valueTarget(): ParamDef[] | null {
  if (ui.amount) return AMOUNTS[ui.amount.lfo][ui.amount.step]!.params.map(param);
  if (ui.menu) return [param(MENUS[ui.menu]!.params[menuIndex]!)];
  if (waveShape) return [param(`${waveShape === 'lfo1' ? 'Lfo1' : 'Lfo2'} Shape`)];
  return null;
}
const leave = () => { ui.menu = null; ui.amount = null; waveShape = null; storing = null; };

// ---- the display: two lines of 16 characters, on the JL8000 site's dot-matrix LCD ----
const line = (s: string) => Array.from({ length: 20 }, (_, i) => { const c = s.charCodeAt(i); return i < 16 && c >= 32 && c < 127 ? c : 32; });
const show = (top: string, bottom: string) => lcd.text([...line(top), ...line(bottom)]);
const slot = (bank: number, program: number) => `${BANK_NAMES[bank - 1] ?? '-'}${String(program).padStart(3, '0')}`;
/** The page the panel is on: the patch (MIDI channel, bank, program and name, as the manual describes it), a menu
 *  parameter, an LFO amount or the store page. */
function screen(): [string, string] {
  const at = (def: ParamDef) => single?.[offset(def)] ?? 0;
  if (storing) return [`STORE TO    ${slot(storing.bank, storing.program)}`, single ? nameOf(single) : ''];
  if (ui.amount) { const step = AMOUNTS[ui.amount.lfo][ui.amount.step]!, def = param(step.params[0]!); return [step.label, valueText(def, at(def))]; }
  const target = valueTarget();
  if (target) {
    // The menu's name at the left of the value line, where the value leaves room for it.
    const [name, value] = paramLines(target[0]!, at(target[0]!)), title = ui.menu ? MENUS[ui.menu]!.title : '';
    return [name, title.length + 1 + value.length <= 16 ? `${title}${' '.repeat(16 - title.length - value.length)}${value}` : value];
  }
  const p = session.value.patch;
  return [`CH1 SINGLE  ${p ? slot(p.bank, p.program) : ''}`, p?.name ?? (single ? nameOf(single) : '')];
}
let back: ReturnType<typeof setTimeout> | undefined;
const refresh = () => { clearTimeout(back); if (session.value.power === 'on') show(...screen()); };
/** A message or a parameter for a moment, then the page again, as the hardware's display does with a knob. */
function flash(top: string, bottom: string) {
  show(top, bottom);
  clearTimeout(back);
  back = setTimeout(refresh, 1500);
}
session.subscribe((s) => s.patch, refresh);

// ---- the panel: knobs and buttons edit the edit buffer; LEDs and knob positions follow it ----
/** Knobs run 0-127; a parameter with a shorter range takes its share (the wave select's 64 steps). */
const toParam = (def: ParamDef, knob: number) => def.min + Math.round((knob / 127) * (def.max - def.min));
const toKnob = (def: ParamDef, value: number) => Math.round(((value - def.min) / Math.max(1, def.max - def.min)) * 127);
let painting = false;
/** Moves every knob (but the one in the user's hand) and every lamp to the edit buffer and the panel's state. */
function paint(except?: Element) {
  const face = $('face');
  ui.power = session.value.power === 'on';
  painting = true;
  try {
    for (const input of face.querySelectorAll<HTMLInputElement>('.knob-input[data-params]')) {
      if (input === except || !single) continue;
      const def = targets(input.dataset.params!, input.dataset.by, single)[0]!;
      knobs().value(input.closest<HTMLElement>('.knob')!, toKnob(def, single[offset(def)]!));
    }
    for (const input of face.querySelectorAll<HTMLInputElement>('.knob-input[data-definable], .knob-input[data-value-knob]')) {
      if (input !== except && ui.power) knobs().value(input.closest<HTMLElement>('.knob')!, freePosition(input));
    }
  } finally { painting = false; }
  for (const el of face.querySelectorAll<HTMLElement>('[data-lamp]')) {
    const state = lamp(el.dataset.lamp!, single, ui);
    el.classList.toggle('vb-lit', state === 'on');
    el.classList.toggle('vb-flash', state === 'flash');
  }
  // The RATE LEDs pulse at a rate the RATE knob sets (0.1 to about 20 Hz): the panel's look, not the engine's LFO phase.
  for (const n of [1, 2]) {
    const v = single?.[offset(param(`Lfo${n} Rate`))] ?? 0;
    face.querySelector<HTMLElement>(`[data-lamp="rate:lfo${n}"]`)?.style.setProperty('--period', `${1 / (0.1 * 2 ** ((v / 127) * 7.6))}s`);
  }
}
function setParams(defs: ParamDef[], value: number, except?: Element) {
  for (const def of defs) {
    const v = Math.max(def.min, Math.min(def.max, value));
    if (single) single[offset(def)] = v;
    send(paramChange(pageOf(def), def.index, v));
  }
  paint(except);
}
const valueOf = (def: ParamDef) => single?.[offset(def)] ?? def.min;
/** The last value a DEFINABLE knob sent to a MIDI controller, by controller number. */
const softControllers = new Map<number, number>();
/** Where a knob without a parameter of its own stands: a DEFINABLE knob at its destination's value (or the last value it
 *  sent to a controller), VALUE at what it edits - the menu parameter, the LFO amount, the store slot, or on the patch
 *  page the program. Before, both stayed at 0 whatever they controlled. VERIFIED: browser_check.py assigns DEFINABLE 1
 *  to Patch Volume and finds it at Patch Volume's value, and VALUE at the program after VALUE +. */
function freePosition(input: HTMLInputElement): number {
  if (input.dataset.definable) {
    const target = definableTarget(VALUE_LISTS.softknobDest![valueOf(param(input.dataset.definable))] ?? 'Off');
    if (target && 'def' in target) return toKnob(target.def, valueOf(target.def));
    return target ? softControllers.get(target.cc) ?? 0 : 0;
  }
  if (storing) return storing.program;
  const target = valueTarget();
  return target ? toKnob(target[0]!, valueOf(target[0]!)) : session.value.patch?.program ?? 0;
}
let programAt: ReturnType<typeof setTimeout> | undefined;
function turnKnob(input: HTMLInputElement) {
  if (painting) return;
  if (input.id === 'volume') return setVolume(Number(input.value));
  if (session.value.power !== 'on' || !single) return;
  const knob = Number(input.value);
  if (input.dataset.params) {
    const defs = targets(input.dataset.params, input.dataset.by, single);
    setParams(defs, toParam(defs[0]!, knob), input);
    flash(...paramLines(defs[0]!, valueOf(defs[0]!)));
  } else if (input.dataset.definable) {
    const destination = VALUE_LISTS.softknobDest![valueOf(param(input.dataset.definable))] ?? 'Off';
    const target = definableTarget(destination);
    if (target && 'cc' in target) { softControllers.set(target.cc, knob); send(Uint8Array.of(0xb0, target.cc, knob)); flash(input.getAttribute('aria-label')!.toUpperCase(), `${destination} ${knob}`); }
    else if (target) { setParams([target.def], toParam(target.def, knob), input); flash(...paramLines(target.def, valueOf(target.def))); }
    else flash(input.getAttribute('aria-label')!.toUpperCase(), destination);
  } else if (input.dataset.valueKnob !== undefined) {
    const target = valueTarget();
    if (storing) { storing.program = knob; refresh(); }
    else if (target) { setParams(target, toParam(target[0]!, knob), input); refresh(); }
    else {
      // On the patch page VALUE selects the program, as −/+ do; the patch loads once the knob rests.
      const bank = session.value.patch?.bank ?? 1;
      flash(`CH1 SINGLE  ${slot(bank, knob)}`, '');
      clearTimeout(programAt);
      programAt = setTimeout(() => void selectPatch(bank, knob), 150);
    }
  }
}
let transposeAt = 0;
function pressButton(b: HTMLButtonElement, e: MouseEvent) {
  if (session.value.power !== 'on' || !single) return;
  const [action, arg = ''] = b.dataset.action!.split(':');
  const defs = b.dataset.params ? targets(b.dataset.params, b.dataset.by, single) : [];
  switch (action) {
    case 'menu':
      if (ui.menu === arg) menuIndex = (menuIndex + 1) % MENUS[arg]!.params.length;
      else { leave(); ui.menu = arg; menuIndex = 0; }
      break;
    case 'single': leave(); break;
    case 'multi': flash('MULTI', 'not on this page'); return;
    case 'part': flash('PART', 'Single mode'); return;
    case 'amount': {
      const lfo = arg as 'lfo1' | 'lfo2';
      if (ui.amount?.lfo === lfo) ui.amount.step = (ui.amount.step + 1) % AMOUNTS[lfo].length;
      else { leave(); ui.amount = { lfo, step: 0 }; }
      break;
    }
    case 'shape': {
      // Sine, triangle, saw, square, then WAVE, where VALUE picks among the further shapes (S&H, S&G, waves).
      const v = valueOf(defs[0]!), next = v < 3 ? v + 1 : v === 3 ? 4 : 0;
      setParams(defs, next);
      leave(); waveShape = next >= 4 ? (arg as 'lfo1' | 'lfo2') : null;
      if (!waveShape) { flash(...paramLines(defs[0]!, next)); return; }
      break;
    }
    case 'toggle': setParams(defs, valueOf(defs[0]!) > 0 ? 0 : 1); flash(...paramLines(defs[0]!, valueOf(defs[0]!))); return;
    case 'cycle': {
      const values = b.dataset.values!.split(',').map(Number);
      setParams(defs, values[(values.indexOf(valueOf(defs[0]!)) + 1) % values.length]!);
      flash(...paramLines(defs[0]!, valueOf(defs[0]!))); return;
    }
    case 'select': {
      // FILTER SELECT: pressing the lit filter's button again selects both, as pressing both buttons does on the panel.
      const def = param('Filter Select'), n = Number(arg), v = valueOf(def);
      setParams([def], v === n ? 2 : n); flash(...paramLines(def, valueOf(def))); return;
    }
    case 'transpose': {
      // Both buttons together are PANIC on the panel: here the second within 400 ms, or a shift-click.
      const now = performance.now();
      if (e.shiftKey || now - transposeAt < 400) { panic(); transposeAt = 0; return; }
      transposeAt = now;
      const def = param('Transpose');
      setParams([def], Math.max(40, Math.min(88, valueOf(def) + 12 * Number(arg)))); flash(...paramLines(def, valueOf(def))); return;
    }
    case 'parameter':
      if (storing) storing.bank = storing.bank === 1 ? 2 : 1;
      else if (ui.amount) ui.amount.step = (ui.amount.step + Number(arg) + AMOUNTS[ui.amount.lfo].length) % AMOUNTS[ui.amount.lfo].length;
      else if (ui.menu) menuIndex = (menuIndex + Number(arg) + MENUS[ui.menu]!.params.length) % MENUS[ui.menu]!.params.length;
      else { const p = session.value.patch ?? { bank: 1, program: 0 }; void selectPatch(((p.bank - 1 + Number(arg)) % BANKS + BANKS) % BANKS + 1, p.program); return; }
      break;
    case 'value': {
      const target = valueTarget();
      if (storing) storing.program = (storing.program + Number(arg) + 128) % 128;
      else if (target) setParams(target, valueOf(target[0]!) + Number(arg));
      else { void step(Number(arg)); return; }
      break;
    }
    case 'store':
      if (!storing) { const p = session.value.patch; leave(); storing = { bank: p && p.bank <= 2 ? p.bank : 1, program: p?.program ?? 0 }; break; }
      // The RAM banks A and B take the edit buffer; they keep it while the page stays open, like the instrument's memory.
      send(singleDump(storing.bank, storing.program, single));
      session.set('patch', { bank: storing.bank, program: storing.program, name: nameOf(single) });
      storing = null; paint(); flash('STORED', nameOf(single)); return;
  }
  paint(); refresh();
}
function panic() {
  for (const cc of [120, 123, 121]) send(Uint8Array.of(0xb0, cc, 0));
  flash('PANIC', 'All notes off');
}

// ---- patches: bank select and program change, then the edit buffer read back for the knobs and the display ----
async function readPatch() {
  if (!vb) return;
  single = (await vb.read()).data;
  const p = session.value.patch;
  session.set('patch', { bank: p?.bank ?? 1, program: p?.program ?? 0, name: nameOf(single) });
  paint();
}
async function selectPatch(bank: number, program: number) {
  if (!vb) return;
  leave();
  send(bankSelect(bank)); send(programChange(program));
  session.set('patch', { bank, program, name: session.value.patch?.name ?? '' });
  await readPatch().catch((e) => status(String(e)));
}
const step = (by: number) => { const p = session.value.patch ?? { bank: 1, program: 0 }; const n = p.program + by; return selectPatch(((p.bank - 1 + Math.floor(n / 128)) % BANKS + BANKS) % BANKS + 1, ((n % 128) + 128) % 128); };

// ---- volume: the master volume knob, a gain after the instrument ----
function setVolume(v: number) { prefs.set('volume', v); if (vb) vb.gain.gain.value = (v / 127) ** 2; }

// ---- keys, stick and MIDI input: everything on channel 1, which the single plays; program changes reread the patch ----
const kb = createKeyboard({ send, octave: () => prefs.value.octave, setOctave: (o) => prefs.set('octave', o), channel: 0 });
const Lever = createLever(send, 0);
const midi = createMidiInput({
  session, prefs, instrument: 'instrument',
  route: (data, channel) => { const bytes = fromInput(data, channel); if (bytes) bytes[0] = bytes[0]! & 0xf0; return bytes; },
  send: (bytes) => { if ((bytes[0]! & 0xf0) === 0xc0) void selectPatch(session.value.patch?.bank ?? 1, bytes[1]!); else send(bytes); },
});

// ---- power ----
/** The user's image when there is one, else the bundled free firmware, as on the JL8000 site. The name shown is the
 *  file's own, not the release's variant, which would name the original instrument (site.test.ts naming rule). */
async function chooseFirmware(): Promise<Firmware> {
  const stored = await userFirmware.load().catch(() => undefined);
  const bytes = stored ? new Uint8Array(stored.bytes) : await fetch(freeFirmwareUrl).then((r) => { if (!r.ok) throw new Error(`The bundled firmware is missing (${r.status}).`); return r.arrayBuffer(); }).then((b) => new Uint8Array(b));
  const known = await describeFirmware(bytes);
  if (known.model && known.model !== 'virus-b') throw new Error('That image belongs to another instrument.');
  return { bytes, name: stored ? `${stored.name}${known.model ? '' : ' (unverified image)'}` : 'Bundled free firmware', verified: !!known.model };
}
async function powerOn() {
  session.set('power', 'booting'); status('Booting the firmware…');
  void midi.enable();
  try {
    context ??= new AudioContext({ latencyHint: 'interactive' });
    await context.resume();
    firmware = await chooseFirmware();
    session.set('firmware', firmware.name);
    lcd.power(true); show('defuss', 'Vaccine B');
    vb = await VaccineB.power(context, firmware.bytes, firmware.verified, (m) => { if ((m[0]! & 0xf0) === 0x90 && m[2]) kb.show(m[1]!, true); });
    setVolume(prefs.value.volume);
    session.set('power', 'on'); status(`On · ${firmware.name}`);
    await selectPatch(session.value.patch?.bank ?? 1, session.value.patch?.program ?? 0);
  } catch (error) {
    vb = undefined; lcd.power(false); session.set('power', 'failed'); status(`Could not start: ${messageOf(error)}`);
  }
}
async function powerOff() {
  if (recorder) stopRecording();
  const was = vb; vb = undefined;
  await was?.close();
  lcd.power(false); single = undefined; paint();
  session.set('power', 'off'); status('Off.');
}
const togglePower = () => { if (session.value.power === 'on') void powerOff(); else if (session.value.power !== 'booting') void powerOn(); };

// ---- firmware choice: the bundled free firmware, or the user's own image ----
async function useFirmwareFile(file: File) {
  try {
    const bytes = await readFirmware(file);
    const known = await describeFirmware(bytes);
    if (known.model && known.model !== 'virus-b') throw new Error('That image belongs to another instrument.');
    await userFirmware.save({ name: file.name, bytes });
    session.set('firmware', `${file.name}${known.model ? '' : ' (unverified image)'}`);
    status(`Loaded ${file.name}. ${session.value.power === 'on' ? 'Restarting…' : 'Press POWER to boot it.'}`);
    if (session.value.power === 'on') { await powerOff(); await powerOn(); }
  } catch (error) { status(messageOf(error)); }
}
async function forgetFirmware() {
  await userFirmware.forget().catch(() => {});
  session.set('firmware', 'Bundled free firmware');
  if (session.value.power === 'on') { await powerOff(); await powerOn(); }
}
void userFirmware.load().then((s) => { if (s) session.set('firmware', s.name); }).catch(() => {});

// ---- the Patches view: every bank's names, read from the running instrument ----
const patches = createStore<PatchList>({ bank: 1, names: null, message: '' });
async function listBank(bank: number) {
  patches.set({ bank, names: null, message: vb ? 'Reading the bank…' : 'Switch the instrument on to list its patches.' });
  if (!vb) return;
  // All 128 requests at once: the instrument answers them in order (engine.ts), faster than one at a time.
  try {
    const names = (await Promise.all(Array.from({ length: 128 }, (_, program) => vb!.read(bank, program)))).map((s) => nameOf(s.data));
    if (patches.value.bank === bank) patches.set({ bank, names, message: '' });
  } catch (error) { if (patches.value.bank === bank) patches.set('message', messageOf(error)); }
}

// ---- presets: the edit buffer, kept in this browser (defuss-store, localStorage) ----
/** A preset's name goes into the single's name bytes, so an exported dump carries it. */
const named = (data: number[], name: string) => data.map((v, i) => (i >= 240 && i < 250 ? (name.charCodeAt(i - 240) || 32) & 127 : v));
const presetActions: PresetActions<Preset> = {
  async store(name) {
    if (!vb) throw new Error('Switch the instrument on first.');
    const data = (await vb.read()).data;
    const label = (name || nameOf(data) || 'Untitled').slice(0, 10);
    library.update((l) => ({ presets: [{ id: crypto.randomUUID(), name: label, saved: new Date().toISOString(), single: data }, ...l.presets] }));
    return `Stored “${label}”.`;
  },
  async load(preset) {
    if (!vb) return 'Switch the instrument on first.';
    send(singleDump(0, EDIT, named(preset.single, preset.name)));
    await readPatch();
    return `Loaded “${preset.name}” into the edit buffer.`;
  },
  syx: (presets) => new Blob(presets.map((p) => new Uint8Array(singleDump(0, EDIT, named(p.single, p.name)))), { type: 'application/octet-stream' }),
  async import(file) {
    const found = [...messages(new Uint8Array(await file.arrayBuffer()))].map(parseSingle).filter((s) => s && isSingle(s.data));
    library.update((l) => ({ presets: [...found.map((s) => ({ id: crypto.randomUUID(), name: nameOf(s!.data) || file.name.slice(0, 10), saved: new Date().toISOString(), single: s!.data })), ...l.presets] }));
    return found.length ? `Imported ${found.length} preset${found.length > 1 ? 's' : ''} from ${file.name}.` : `${file.name} holds no single dump.`;
  },
};

// ---- record & render ----
function stopRecording() {
  if (!recorder) return;
  for (const n of kb.all()) send(Uint8Array.of(0x80, n, 64));
  const take = recorder.stop(); recorder = undefined;
  if (vb) vb.ontap = undefined;
  session.update((s) => ({ ...s, recording: false, take }));
}
async function toggleRecording() {
  if (recorder) return stopRecording();
  if (!vb || !context) return renderMessage(session, 'Switch the instrument on first.');
  try {
    const start = (await vb.read()).data;
    recorder = new Recorder(start, () => context!.currentTime);
    vb.ontap = recorder.tap;
    session.set('recording', true);
  } catch (error) { renderMessage(session, messageOf(error)); }
}

// ---- the page ----
const ROUTES = [
  { id: 'play', path: '/', label: 'Play' }, { id: 'patches', path: '/patches', label: 'Patches' }, { id: 'presets', path: '/presets', label: 'Presets' },
  { id: 'render', path: '/render', label: 'Record & render' }, { id: 'setup', path: '/setup', label: 'Firmware & MIDI' }, { id: 'guide', path: '/guide', label: 'Guide' },
];
const octave = () => { const o = prefs.value.octave; return o > 0 ? `+${o}` : String(o); };
morph($('app'), (
  <>
    <Header name="Vaccine B" routes={ROUTES} session={session} />
    <main>
      <Instrument face={<Face onKnob={turnKnob} onButton={pressButton} onPower={togglePower} />} keys={<kb.Keys />}
        lever={<Lever class="vb-lever" label="Pitch bend and modulation" modLabel="Modulation wheel" />}
        octave={<Reactive tag="output" id="octave" store={prefs} render={octave} />} />
      <div class="views">
        <PlayView />
        <PatchesView list={patches} onBank={(bank) => void listBank(bank)} onProgram={(program) => void selectPatch(patches.value.bank, program)} />
        <PresetsView library={library} nameLength={10} placeholder="The patch's name" exportName="vaccine-b-presets.syx" actions={presetActions}
          description="Store the sound you hear, with every edit, and bring it back later. Presets stay in this browser; export them as .syx single dumps the hardware also loads." />
        <RenderView session={session} prefs={prefs} onRecord={toggleRecording}
          onRender={() => renderTake({ session, prefs, assetBase, firmware: async () => (firmware ??= await chooseFirmware()), prefix: 'vaccine-b' })}
          description="Record what you play, knobs and buttons included, then render it offline: a second instrument boots the same firmware, starts from the sound you recorded with and plays your take into a WAV file, without dropouts." />
        <View id="setup" title="Firmware and MIDI">
          <FirmwareSetup session={session} none="Bundled free firmware" forget="Use the bundled free firmware" onFile={useFirmwareFile} onForget={forgetFirmware}
            note="The instrument boots the bundled free firmware. Load your own 512 KiB flash image (.bin) of this instrument instead: it stays in this browser and is never uploaded." />
          <midi.MidiSetup note="Once the instrument is on, every connected MIDI keyboard plays it on any channel; program changes select patches in the current bank. The browser asks for MIDI access the first time you press POWER." />
        </View>
        <GuideView />
        <NotFound />
      </div>
    </main>
    <Footer>The firmware's sound, emulated. This project is not affiliated with the original vendor. Built on <a class="link" href="https://github.com/dsp56300/gearmulator">Gearmulator</a> and the defuss libraries.</Footer>
  </>
));

// ---- after the render: the display, the zoom, the volume knob and what follows the session ----
const lcd = new Lcd($<HTMLCanvasElement>('lcd'), $<HTMLOutputElement>('lcd-text'));
/** The panel's own width (its sections' content), measured before the first zoom. */
const DESIGN_WIDTH = $('instrument').offsetWidth;
const fit = () => { const zoom = Math.min(1, Math.max(0.5, ($('stage').clientWidth - 8) / DESIGN_WIDTH)); $('instrument').style.setProperty('zoom', String(zoom)); };
addEventListener('resize', fit); fit();
// The stored volume is the knob's authored value: the knob component starts after this script and reads it then. A value
// written into the knob before it starts was lost, and the knob drew 0 while the gain played the stored volume.
// VERIFIED: browser_check.py reloads a stored volume of 50 and finds the knob at 50.
$('volume').setAttribute('value', String(prefs.value.volume));
queueMicrotask(() => knobs().value($('volume').closest<HTMLElement>('.knob')!, prefs.value.volume));
session.subscribe((s) => s.power, (power) => {
  $('power').setAttribute('aria-pressed', String(power === 'on'));
  $('instrument').dataset.power = power;
  paint();
}, { immediate: true });
startRouter({ routes: ROUTES, name: 'Vaccine B', onRoute: (id) => { if (id === 'patches') void listBank(patches.value.bank); } });
