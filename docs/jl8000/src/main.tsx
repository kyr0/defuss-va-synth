/**
 * The JL8000 page: it renders the components once (the instrument, the views) and wires the engine's messages to
 * LEDs, display and knobs. Kept as glue over small modules that hold the logic (protocol, engine, sync, presets
 * state, takes) and the components (panel, views, and docs/shared for what both sites have).
 * Why the panel is rendered once and then updated in place: defuss-shadcn adds each knob's dial to the rendered knob,
 * which a later morph of that markup would remove, and LEDs change far more often than a morph of the panel is cheap.
 * VERIFIED: browser_check.py drives every view and the panel on the running firmware.
 */
import './styles.css';
import 'defuss-shadcn/dist/components/core.js';
import 'defuss-shadcn/dist/components/knob/knob.js';
import { morph } from 'defuss-morph';
import { describeFirmware } from '../../../src/index.ts';
import bestOf from '../../../demo/best-of.json';
import type { BestOf } from '../../../demo/best-of.ts';
import { createKeyboard, createLever } from '../../shared/keyboard.tsx';
import { createMidiInput } from '../../shared/midi.tsx';
import { FirmwareSetup, Footer, Header, NotFound, PresetsView, RenderView, View, renderMessage, renderTake, startRouter, type PresetActions } from '../../shared/site.tsx';
import { Jp8000, assetBase } from './engine.ts';
import { forgetUserFirmware, freeFirmwareUrl, loadUserFirmware, readFirmware, saveUserFirmware } from './firmware.ts';
import { Lcd, NEGATIVE } from './lcd.ts';
import { route } from './midi-input.ts';
import { Face, Instrument, NUMBERS, SWITCH } from './panel.tsx';
import { BLOCKS, absorb, button, complete, lit, messages, nameOf, parseDt1, performanceDt1, pot, PERFORM, REMOTE, type Block, type Performance } from '../../../src/jl8000/protocol.ts';
import { isPerformance, library, prefs, session, type Preset } from './state.ts';
import { createKnobSync } from './sync.ts';
import { Recorder } from './takes.ts';
import { DemosView, GuideView, PlayView, demoPlayers } from './views.tsx';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const knobs = () => (globalThis as unknown as { df$: { shadcn: { knob: { value(el: HTMLElement, v?: number): number } } } }).df$.shadcn.knob;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

type Firmware = { bytes: Uint8Array; name: string; verified: boolean };
let jp: Jp8000 | undefined, context: AudioContext | undefined, firmware: Firmware | undefined;
let latches: number[] = Array.from({ length: 32 }, () => 0);
let recorder: Recorder | undefined;
const status = (text: string) => session.set('status', text);
const send = (bytes: Uint8Array) => { void jp?.send(bytes).catch((e) => status(String(e))); };

// ---- buttons: pressed while held, as the panel scan sees a real key; the sound-changing ones sync the knobs ----
const held = new Set<number>();
const SYNCING = new Set<number>([SWITCH.valueUp, SWITCH.valueDown, SWITCH.perform, SWITCH.upper, SWITCH.lower, SWITCH.write, SWITCH.exit, ...NUMBERS, 186]);
function press(code: number, down: boolean) {
  if (down === held.has(code)) return;
  if (down) held.add(code); else held.delete(code);
  document.querySelector(`[data-switch="${code}"]`)?.classList.toggle('jp-pressed', down);
  send(button(code, down));
  if (SYNCING.has(code)) sync.press(down, code);
}
addEventListener('blur', () => { for (const code of held) press(code, false); });

// ---- pots: a move sends the A/D value; a sync shows the selected sound's values without sending ----
let showing = false, dragging = false;
const pending = new Map<number, number>();
function potMoved(input: HTMLInputElement) {
  if (showing) return;
  const min = Number(input.min), max = Number(input.max);
  pending.set(Number(input.dataset.fader), ((Number(input.value) - min) / (max - min)) * 1023);
  if (pending.size === 1) requestAnimationFrame(() => { for (const [fader, adc] of pending) send(pot(fader, adc)); pending.clear(); });
}
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { dragging = false; });
const shownPart = (): Block => (lit(latches, 41) && !lit(latches, 40) ? 'lower' : 'upper');
/** The value a pot shows, from the temporary performance (panel.tsx data-param). */
function paramValue(param: string, p: Partial<Performance>): number | undefined {
  const part = p[shownPart()];
  if (param === 'tempo') return p.common ? p.common[0x22]! * 128 + p.common[0x23]! : undefined;
  if (param === 'lfo2') return part ? part[[0x1a, 0x2d, 0x35][part[0x14]!] ?? 0x1a] : undefined;
  return part?.[Number(param.slice(2))];
}
function showPerformance(p: Partial<Performance>) {
  showing = true;
  try {
    for (const input of $('face').querySelectorAll<HTMLInputElement>('input[data-param]')) {
      const v = paramValue(input.dataset.param!, p);
      if (v === undefined || v < 0) continue;
      if (input.classList.contains('knob-input')) knobs().value(input.closest<HTMLElement>('.knob')!, v);
      else input.value = String(v);
    }
  } finally { showing = false; }
}
const sync = createKnobSync({ engine: () => jp, shownPart, show: showPerformance, dragging: () => dragging });

// ---- volume: the analog knob after the instrument, here a gain ----
function setVolume(v: number) { if (jp) jp.gain.gain.value = (v / 127) ** 2; if (prefs.value.volume !== v) prefs.set('volume', v); }

// ---- keys, lever and MIDI input: on the Remote Control channel, as the instrument's own keyboard ----
const kb = createKeyboard({ send, octave: () => prefs.value.octave, setOctave: (o) => prefs.set('octave', o), channel: REMOTE });
const Lever = createLever(send, REMOTE);
const midi = createMidiInput({
  session, prefs, route, instrument: 'JL8000',
  send: (bytes) => { send(bytes); if ((bytes[0]! & 0xf0) === 0xc0 && (bytes[0]! & 15) === PERFORM) sync.afterChange(); },
});

// ---- power ----
async function chooseFirmware(): Promise<Firmware> {
  const stored = await loadUserFirmware().catch(() => undefined);
  const bytes = stored ? new Uint8Array(stored.bytes) : await fetch(freeFirmwareUrl).then((r) => { if (!r.ok) throw new Error(`The bundled firmware is missing (${r.status}).`); return r.arrayBuffer(); }).then((b) => new Uint8Array(b));
  const known = await describeFirmware(bytes);
  if (known.model && known.model !== 'jp8000') throw new Error('That image belongs to another instrument.');
  return { bytes, name: stored ? `${stored.name}${known.variant ? ` (${known.variant})` : ' (unverified image)'}` : 'Bundled free firmware', verified: !!known.model };
}
async function powerOn() {
  session.set('power', 'booting'); status('Booting the firmware…');
  void midi.enable();
  try {
    context ??= new AudioContext({ latencyHint: 'interactive' });
    await context.resume();
    firmware = await chooseFirmware();
    session.set('firmware', firmware.name);
    lcd.power(true);
    jp = await Jp8000.power(context, firmware.bytes, firmware.verified, (out) => {
      if (out.kind === 'lcd') { lcd.text(out.ddram); sync.display(); }
      else if (out.kind === 'cgram') lcd.glyphs(out.data);
      else if (out.kind === 'leds') { latches = out.latches; paintLeds(); }
      else if (out.kind === 'note') kb.show(out.note, out.on);
    });
    setVolume(prefs.value.volume);
    session.set('power', 'on'); status(`On · ${firmware.name}`);
    sync.schedule(1500);
  } catch (error) {
    jp = undefined; lcd.power(false); session.set('power', 'failed'); status(`Could not start: ${messageOf(error)}`);
  }
}
async function powerOff() {
  if (recorder) stopRecording();
  const was = jp; jp = undefined;
  await was?.close();
  lcd.power(false); latches.fill(0); paintLeds();
  session.set('power', 'off'); status('Off.');
}
const togglePower = () => { if (session.value.power === 'on') void powerOff(); else if (session.value.power !== 'booting') void powerOn(); };

// ---- firmware choice ----
async function useFirmwareFile(file: File) {
  try {
    const bytes = await readFirmware(file);
    const known = await describeFirmware(bytes);
    if (known.model && known.model !== 'jp8000') throw new Error('That image belongs to another instrument.');
    await saveUserFirmware({ name: file.name, bytes });
    session.set('firmware', `${file.name}${known.variant ? ` (${known.variant})` : ' (unverified image)'}`);
    status(`Loaded ${file.name}. ${session.value.power === 'on' ? 'Restarting…' : 'Press Power to boot it.'}`);
    if (session.value.power === 'on') { await powerOff(); await powerOn(); }
  } catch (error) { status(messageOf(error)); }
}
async function forgetFirmware() {
  await forgetUserFirmware().catch(() => {});
  session.set('firmware', 'Bundled free firmware');
  if (session.value.power === 'on') { await powerOff(); await powerOn(); }
}
void loadUserFirmware().then((s) => { if (s) session.set('firmware', s.name); }).catch(() => {});

// ---- presets: the temporary performance, kept in this browser (defuss-store, localStorage) ----
const presetActions: PresetActions<Preset> = {
  async store(name) {
    if (!jp) throw new Error('Switch the instrument on first.');
    const p = await jp.capture();
    const named = (name || nameOf(p.common) || 'Untitled').slice(0, 16);
    library.update((l) => ({ presets: [{ id: crypto.randomUUID(), name: named, saved: new Date().toISOString(), performance: p }, ...l.presets] }));
    return `Stored “${named}”.`;
  },
  async load(preset) {
    if (!jp) return 'Switch the instrument on first.';
    await jp.recall(preset.performance); showPerformance(preset.performance);
    return `Loaded “${preset.name}” into the temporary performance. WRITE stores it in the instrument.`;
  },
  syx: (presets) => new Blob(presets.flatMap((p) => performanceDt1(p.performance)).map((m) => new Uint8Array(m)), { type: 'application/octet-stream' }),
  async import(file) {
    // A file holds one or more performances, each as DT1 messages to the temporary area in block order (performanceDt1).
    const found: Performance[] = [];
    let current: Partial<Performance> = {};
    for (const m of messages(new Uint8Array(await file.arrayBuffer()))) {
      const d = parseDt1(m);
      if (!d) continue;
      if (d.at === BLOCKS.common.at && Object.keys(current).length) { if (complete(current)) found.push(current); current = {}; }
      absorb(current, d.at, d.data);
    }
    if (complete(current)) found.push(current);
    const valid = found.filter(isPerformance);
    library.update((l) => ({ presets: [...valid.map((performance) => ({ id: crypto.randomUUID(), name: nameOf(performance.common) || file.name.slice(0, 16), saved: new Date().toISOString(), performance })), ...l.presets] }));
    return valid.length ? `Imported ${valid.length} preset${valid.length > 1 ? 's' : ''} from ${file.name}.` : `${file.name} holds no complete JL8000 performance.`;
  },
};

// ---- record & render ----
function stopRecording() {
  if (!recorder) return;
  for (const n of kb.all()) send(Uint8Array.of(0x80 | REMOTE, n, 64));
  const take = recorder.stop(); recorder = undefined;
  if (jp) jp.ontap = undefined;
  session.update((s) => ({ ...s, recording: false, take }));
}
async function toggleRecording() {
  if (recorder) return stopRecording();
  if (!jp || !context) return renderMessage(session, 'Switch the instrument on first.');
  try {
    const start = await jp.capture();
    recorder = new Recorder(start, lit(latches, 42), () => context!.currentTime);
    jp.ontap = recorder.tap;
    session.set('recording', true);
  } catch (error) { renderMessage(session, messageOf(error)); }
}

// ---- the page ----
const ROUTES = [
  { id: 'play', path: '/', label: 'Play' }, { id: 'demos', path: '/demos', label: 'Demos' }, { id: 'presets', path: '/presets', label: 'Presets' },
  { id: 'render', path: '/render', label: 'Record & render' }, { id: 'setup', path: '/setup', label: 'Firmware & MIDI' }, { id: 'guide', path: '/guide', label: 'Guide' },
];
morph($('app'), (
  <>
    <Header name="JL8000" routes={ROUTES} session={session} />
    <main>
      <Instrument onPower={togglePower} keys={<kb.Keys />} face={
        <Face lever={<Lever label="Pitch bend and modulation lever" modLabel="Modulation (LFO 2)" />}
          onSwitch={press} onPot={potMoved} onVolume={setVolume} onGrab={() => { dragging = true; }} />
      } />
      <div class="views">
        <PlayView prefs={prefs} />
        <DemosView bestOf={bestOf as BestOf} />
        <PresetsView library={library} nameLength={16} placeholder="The performance's name" exportName="jp8000-presets.syx" actions={presetActions}
          description="Store the sound you hear, with every edit of both parts, and bring it back later. Presets stay in this browser; export them as .syx files a hardware JL8000 also loads." />
        <RenderView session={session} prefs={prefs} onRecord={toggleRecording}
          onRender={() => renderTake({ session, prefs, assetBase, firmware: async () => (firmware ??= await chooseFirmware()), prefix: 'jp8000' })}
          description="Record what you play, knobs and buttons included, then render it offline: a second JL8000 boots the same firmware, starts from the sound you recorded with and plays your take into a WAV file, sample for sample and without dropouts." />
        <View id="setup" title="Firmware and MIDI">
          <FirmwareSetup session={session} none="Bundled free firmware" forget="Use the bundled free firmware" onFile={useFirmwareFile} onForget={forgetFirmware}
            note="The instrument boots the bundled free firmware. Load your own 512 KiB JL8000 flash image (.bin) instead: it stays in this browser and is never uploaded." />
          <midi.MidiSetup note="Once the JL8000 is on, every connected MIDI keyboard plays it on any channel, like its own keys: key mode, arpeggiator and RPS apply, and program changes select performances. The browser asks for MIDI access the first time you press POWER. Choose one input or channel here to narrow that." />
        </View>
        <GuideView />
        <NotFound />
      </div>
    </main>
    <Footer>The firmware's sound and behavior, emulated. This project is not affiliated with the original vendor. Built on <a class="link" href="https://github.com/dsp56300/gearmulator">Gearmulator</a> and the defuss libraries.</Footer>
  </>
));

// ---- after the render: the display, the zoom, the lamps and what follows the session ----
const lcd = new Lcd($<HTMLCanvasElement>('lcd'), $<HTMLOutputElement>('lcd-text'), NEGATIVE);
const DESIGN_WIDTH = 1660;
const fit = () => { const zoom = Math.min(1, Math.max(0.5, ($('stage').clientWidth - 8) / DESIGN_WIDTH)); $('instrument').style.setProperty('zoom', String(zoom)); };
addEventListener('resize', fit); fit();
// The stored volume is the knob's authored value: the knob component starts after this script and reads it then. A value
// written into the knob before it starts was lost, and the knob drew 96 whatever volume the gain played.
// VERIFIED: a stored volume of 50 reloads as 50 on the knob (probe 2026-12-12).
$('volume').setAttribute('value', String(prefs.value.volume));
queueMicrotask(() => knobs().value($('volume').closest<HTMLElement>('.knob')!, prefs.value.volume));
/** Each lamp shows the share of its LED numbers that are lit (one number: on or off); power-off zeroes them. */
const lamps = [...document.querySelectorAll<HTMLElement>('[data-led]')].map((el) => ({ el, leds: el.dataset.led!.split(' ').map(Number) }));
function paintLeds() {
  for (const { el, leds } of lamps) {
    const share = leds.filter((n) => lit(latches, n)).length / leds.length;
    el.style.setProperty('--lit', String(share));
    el.toggleAttribute('data-on', share > 0);
  }
}
paintLeds();
session.subscribe((s) => s.power, (power) => {
  $('power').setAttribute('aria-pressed', String(power === 'on'));
  $('instrument').dataset.power = power;
}, { immediate: true });
startRouter({ routes: ROUTES, name: 'JL8000', onRoute: (id) => { if (id !== 'demos') for (const a of demoPlayers()) a.pause(); } });
