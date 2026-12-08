/**
 * The page's wiring: the panel's markup and events, the engine's messages to LEDs, display and knobs, and the views.
 * Kept as glue over small modules (protocol, panel, engine, keyboard, presets state, takes) that hold the logic.
 * VERIFIED: browser_check.py drives every view and the panel on the running firmware.
 */
import './styles.css';
import 'defuss-shadcn/dist/components/core.js';
import 'defuss-shadcn/dist/components/knob/knob.js';
import { df$ } from 'defuss-query';
import { morph } from 'defuss-morph';
import { createRouter } from 'defuss-dom-router';
import { describeFirmware } from '../../../src/index.ts';
import bestOf from '../../../demo/best-of.json';
import { demosMarkup } from './demos.ts';
import { Jp8000, assetBase } from './engine.ts';
import { forgetUserFirmware, freeFirmwareUrl, loadUserFirmware, readFirmware, saveUserFirmware } from './firmware.ts';
import { attachKeyboard, attachLever, keyboardMarkup } from './keyboard.ts';
import { Lcd } from './lcd.ts';
import { ALL_INPUTS, MidiIn, NO_INPUT } from './midi-input.ts';
import { NUMBERS, SWITCH, escapeHtml, panelMarkup } from './panel.ts';
import { BLOCKS, absorb, button, complete, lit, messages, nameOf, parseDt1, performanceDt1, pot, PERFORM, type Block, type Performance } from './protocol.ts';
import { isPerformance, library, prefs, session, type Preset } from './state.ts';
import type { BestOf } from '../../../demo/best-of.ts';
import { Recorder, type RenderJob } from './takes.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = escapeHtml;
const knobs = () => (globalThis as unknown as { df$: { shadcn: { knob: { value(el: HTMLElement, v?: number): number } } } }).df$.shadcn.knob;

// ---- the instrument's face and keys, built once from panel.ts (defuss-morph reconciles them into the page) ----
morph($('face'), panelMarkup());
morph($('keybed'), keyboardMarkup());
const lcd = new Lcd($<HTMLCanvasElement>('lcd'), $<HTMLOutputElement>('lcd-text'));
const DESIGN_WIDTH = 1560;
const fit = () => { const zoom = Math.min(1, Math.max(0.5, ($('stage').clientWidth - 8) / DESIGN_WIDTH)); $('instrument').style.setProperty('zoom', String(zoom)); };
addEventListener('resize', fit); fit();

type Firmware = { bytes: Uint8Array; name: string; verified: boolean };
let jp: Jp8000 | undefined, context: AudioContext | undefined, firmware: Firmware | undefined;
let latches: number[] = Array.from({ length: 32 }, () => 0);
let performance: Partial<Performance> = {};
let recorder: Recorder | undefined;

session.subscribe((s) => s.status, (text) => df$('#status').text(text), { immediate: true });
const status = (text: string) => session.set('status', text);
const send = (bytes: Uint8Array) => { void jp?.send(bytes).catch((e) => status(String(e))); };

// ---- LEDs: each lamp shows the share of its LED numbers that are lit (one number: on or off); power-off zeroes them ----
const lamps = [...document.querySelectorAll<HTMLElement>('[data-led]')].map((el) => ({ el, leds: el.dataset.led!.split(' ').map(Number) }));
function paintLeds() {
  for (const { el, leds } of lamps) {
    const share = leds.filter((n) => lit(latches, n)).length / leds.length;
    el.style.setProperty('--lit', String(share));
    el.toggleAttribute('data-on', share > 0);
  }
}

// ---- buttons: pressed while held, as the panel scan sees a real key ----
const held = new Set<number>();
let syncTimer: ReturnType<typeof setTimeout> | undefined;
const SYNCING = new Set<number>([SWITCH.valueUp, SWITCH.valueDown, SWITCH.perform, SWITCH.upper, SWITCH.lower, SWITCH.write, SWITCH.exit, ...NUMBERS, 186]);
function press(code: number, down: boolean) {
  if (down === held.has(code)) return;
  if (down) held.add(code); else held.delete(code);
  document.querySelector(`[data-switch="${code}"]`)?.classList.toggle('jp-pressed', down);
  send(button(code, down));
  if (SYNCING.has(code)) armSync(down);
}
const face = $('face');
face.addEventListener('pointerdown', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-switch]');
  if (!b) return;
  press(Number(b.dataset.switch), true);
  try { b.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer tracks: the release below still ends the press */ }
  const up = () => { press(Number(b.dataset.switch), false); b.removeEventListener('pointerup', up); b.removeEventListener('pointercancel', up); };
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
});
face.addEventListener('keydown', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-switch]'); if (b && (e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); press(Number(b.dataset.switch), true); } });
face.addEventListener('keyup', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-switch]'); if (b && (e.key === ' ' || e.key === 'Enter')) press(Number(b.dataset.switch), false); });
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
face.addEventListener('knob-change', (e) => {
  const input = (e.target as HTMLElement).querySelector<HTMLInputElement>('input[data-fader]');
  if (input) potMoved(input);
  else if ((e.target as HTMLElement).querySelector('#volume')) setVolume(Number(($('volume') as HTMLInputElement).value));
});
face.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (t.matches('.slider[data-fader]')) potMoved(t); });
face.addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).closest('.knob, .jp-fader')) dragging = true; }, true);
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { dragging = false; });

/** The value a pot shows, from the temporary performance (panel.ts data-param). */
function paramValue(param: string, p: Partial<Performance>): number | undefined {
  const part = lit(latches, 41) && !lit(latches, 40) ? p.lower : p.upper;
  if (param === 'tempo') return p.common ? p.common[0x22]! * 128 + p.common[0x23]! : undefined;
  if (param === 'lfo2') return part ? part[[0x1a, 0x2d, 0x35][part[0x14]!] ?? 0x1a] : undefined;
  return part?.[Number(param.slice(2))];
}
function showPerformance(p: Partial<Performance>) {
  showing = true;
  try {
    for (const input of face.querySelectorAll<HTMLInputElement>('input[data-param]')) {
      const v = paramValue(input.dataset.param!, p);
      if (v === undefined || v < 0) continue;
      if (input.classList.contains('knob-input')) knobs().value(input.closest<HTMLElement>('.knob')!, v);
      else input.value = String(v);
    }
  } finally { showing = false; }
}
/**
 * After a sound change, read the temporary performance and move the knobs and sliders to it. The sync starts when the
 * display shows the change: the firmware has loaded the sound by then (VERIFIED: offline probe, data read at the
 * display change equals data read a second later), while a fixed wait either reads too early or wastes time. It reads
 * the patch the knobs show, then common (tempo), moving the knobs after each; UPPER and LOWER sync the other patch
 * when they select it. A newer change supersedes a sync in progress, after the request in flight. VERIFIED: browser_check.py, a preset change moves the knobs within 750 ms, median of three (about 0.5 s here; it was 1.5 s).
 */
let syncArmed = false, displayChanged = false, syncGeneration = 0, disarmTimer: ReturnType<typeof setTimeout> | undefined;
/** Armed from a press until shortly after its release: the display changes while the button is still down (about
 *  110 ms in), and a held VALUE button repeats, each step superseding the sync before. */
function armSync(down: boolean) {
  clearTimeout(disarmTimer);
  syncArmed = true;
  if (down) { displayChanged = false; return; }
  if (!displayChanged) scheduleSync(250); // a press that has not changed the display (yet), such as UPPER or LOWER
  disarmTimer = setTimeout(() => { syncArmed = false; }, 600);
}
const syncAfterChange = () => { armSync(true); armSync(false); };
function onDisplay() {
  if (!syncArmed) return;
  displayChanged = true;
  scheduleSync(10);
}
function scheduleSync(delay = 450) {
  clearTimeout(syncTimer);
  const generation = ++syncGeneration;
  syncTimer = setTimeout(async () => {
    if (!jp) return;
    if (dragging) return scheduleSync();
    const shown: Block = lit(latches, 41) && !lit(latches, 40) ? 'lower' : 'upper';
    const order: Block[] = [shown, 'common'];
    const stale = () => generation !== syncGeneration;
    try {
      const p = await jp.read(order, (p) => { if (!stale()) showPerformance(p); }, stale);
      if (!stale()) performance = p;
    } catch { /* the next sound change asks again */ }
  }, delay);
}

// ---- volume: the analog knob after the instrument, here a gain ----
function setVolume(v: number) { if (jp) jp.gain.gain.value = (v / 127) ** 2; if (prefs.value.volume !== v) prefs.set('volume', v); }
knobs().value($('volume').closest<HTMLElement>('.knob')!, prefs.value.volume);

// ---- the keys and the lever ----
const kb = attachKeyboard($('keybed'), send, () => prefs.value.octave, (o) => prefs.set('octave', o));
attachLever($('lever'), send);
prefs.subscribe((p) => p.octave, (o) => df$('#octave').text(o > 0 ? `+${o}` : String(o)), { immediate: true });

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
  void enableMidi();
  try {
    context ??= new AudioContext({ latencyHint: 'interactive' });
    await context.resume();
    firmware = await chooseFirmware();
    session.set('firmware', firmware.name);
    lcd.power(true);
    jp = await Jp8000.power(context, firmware.bytes, firmware.verified, (out) => {
      if (out.kind === 'lcd') { lcd.text(out.ddram); onDisplay(); }
      else if (out.kind === 'cgram') lcd.glyphs(out.data);
      else if (out.kind === 'leds') { latches = out.latches; paintLeds(); }
      else if (out.kind === 'note') kb.show(out.note, out.on);
    });
    setVolume(prefs.value.volume);
    session.set('power', 'on'); status(`On · ${firmware.name}`);
    scheduleSync(1500);
  } catch (error) {
    jp = undefined; lcd.power(false); session.set('power', 'failed'); status(`Could not start: ${error instanceof Error ? error.message : error}`);
  }
}
async function powerOff() {
  if (recorder) stopRecording();
  const was = jp; jp = undefined;
  await was?.close();
  lcd.power(false); latches.fill(0); paintLeds();
  session.set('power', 'off'); status('Off.');
}
$('power').addEventListener('click', () => { if (session.value.power === 'on') void powerOff(); else if (session.value.power !== 'booting') void powerOn(); });
session.subscribe((s) => s.power, (power) => {
  $('power').setAttribute('aria-pressed', String(power === 'on'));
  $('instrument').dataset.power = power;
  $<HTMLButtonElement>('render-wav').disabled = !session.value.take || power === 'booting';
}, { immediate: true });

// ---- MIDI input ----
const midi = new MidiIn((bytes) => { send(bytes); if ((bytes[0]! & 0xf0) === 0xc0 && (bytes[0]! & 15) === PERFORM) syncAfterChange(); }, (inputs) => session.set('midiInputs', inputs));
morph($('midi-channel'), ['<option value="0">All (omni)</option>', ...Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`)].join(''));
($('midi-channel') as HTMLSelectElement).value = String(prefs.value.midiChannel);
session.subscribe((s) => s.midiInputs, (inputs) => {
  const select = $<HTMLSelectElement>('midi-input');
  morph(select, [`<option value="${ALL_INPUTS}">All inputs</option>`, ...inputs.map((i) => `<option value="${esc(i.id)}">${esc(i.name)}</option>`), `<option value="${NO_INPUT}">None</option>`].join(''));
  const wanted = prefs.value.midiInput;
  // A chosen keyboard that is not connected leaves the others playing until it is back.
  select.value = wanted === NO_INPUT || inputs.some((i) => i.id === wanted) ? wanted : ALL_INPUTS;
  select.disabled = session.value.midi !== 'on';
  midi.use(select.value, prefs.value.midiChannel);
  df$('#midi-status').text(session.value.midi === 'on' ? (inputs.length ? `${inputs.length} input${inputs.length > 1 ? 's' : ''} found.` : 'No MIDI input connected.') : '');
});
/** MIDI is on by default: switching the instrument on asks for access once; a refusal leaves the page without it. */
async function enableMidi() {
  if (session.value.midi === 'on' || session.value.midi === 'asking') return;
  if (!MidiIn.available) { session.set('midi', 'unavailable'); df$('#midi-status').text('This browser has no Web MIDI.'); return; }
  session.set('midi', 'asking');
  try { await midi.enable(); session.set('midi', 'on'); session.set('midiInputs', [...session.value.midiInputs]); }
  catch { session.set('midi', 'off'); df$('#midi-status').text('MIDI access was not allowed. Allow it in the site settings and switch the LT-8000 on again.'); }
}
$('midi-input').addEventListener('change', (e) => { prefs.set('midiInput', (e.target as HTMLSelectElement).value); midi.use(prefs.value.midiInput, prefs.value.midiChannel); });
// The select shows the input in use, which is All inputs while a chosen keyboard is unplugged.
$('midi-channel').addEventListener('change', (e) => { prefs.set('midiChannel', Number((e.target as HTMLSelectElement).value)); midi.use($<HTMLSelectElement>('midi-input').value, prefs.value.midiChannel); });

// ---- firmware choice ----
session.subscribe((s) => s.firmware, (name) => df$('#firmware-name').text(name || 'Bundled free firmware'), { immediate: true });
$('firmware-file').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement, file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const bytes = await readFirmware(file);
    const known = await describeFirmware(bytes);
    if (known.model && known.model !== 'jp8000') throw new Error('That image belongs to another instrument.');
    await saveUserFirmware({ name: file.name, bytes });
    session.set('firmware', `${file.name}${known.variant ? ` (${known.variant})` : ' (unverified image)'}`);
    status(`Loaded ${file.name}. ${session.value.power === 'on' ? 'Restarting…' : 'Press Power to boot it.'}`);
    if (session.value.power === 'on') { await powerOff(); await powerOn(); }
  } catch (error) { status(error instanceof Error ? error.message : String(error)); }
});
$('firmware-forget').addEventListener('click', async () => {
  await forgetUserFirmware().catch(() => {});
  session.set('firmware', 'Bundled free firmware');
  if (session.value.power === 'on') { await powerOff(); await powerOn(); }
});
void loadUserFirmware().then((s) => { if (s) session.set('firmware', `${s.name}`); }).catch(() => {});

// ---- presets: the temporary performance, kept in this browser (defuss-store, localStorage) ----
library.subscribe((l) => l.presets, (presets) => {
  morph($('preset-list'), presets.length ? presets.map((p) => `<tr class="table-row" id="preset-${esc(p.id)}">
    <td class="table-cell"><input class="input" data-size="sm" maxlength="16" value="${esc(p.name)}" data-id="${esc(p.id)}" aria-label="Name of preset ${esc(p.name)}" /></td><td class="table-cell muted">${esc(new Date(p.saved).toLocaleString())}</td>
    <td class="table-cell actions"><button class="btn" data-size="sm" type="button" data-action="load" data-id="${esc(p.id)}">Load</button>
    <button class="btn" data-size="sm" data-variant="outline" type="button" data-action="export" data-id="${esc(p.id)}">Export</button>
    <button class="btn" data-size="sm" data-variant="ghost" type="button" data-action="delete" data-id="${esc(p.id)}">Delete</button></td></tr>`).join('')
    : '<tr class="table-row"><td class="table-cell muted" colspan="3">No presets yet. Switch the instrument on, find a sound and store it.</td></tr>');
  $<HTMLButtonElement>('preset-export-all').disabled = !presets.length;
}, { immediate: true });
const presetMessage = (text: string) => df$('#preset-message').text(text);
const syx = (presets: Preset[]) => new Blob(presets.flatMap((p) => performanceDt1(p.performance)).map((m) => new Uint8Array(m)), { type: 'application/octet-stream' });
function download(blob: Blob, name: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
const fileName = (name: string) => `${name.replace(/[^\w.-]+/g, '_') || 'preset'}.syx`;
$('preset-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!jp) { presetMessage('Switch the instrument on first.'); return; }
  try {
    const p = await jp.capture();
    const name = (($('preset-name') as HTMLInputElement).value.trim() || nameOf(p.common) || 'Untitled').slice(0, 16);
    library.update((l) => ({ presets: [{ id: crypto.randomUUID(), name, saved: new Date().toISOString(), performance: p }, ...l.presets] }));
    ($('preset-name') as HTMLInputElement).value = '';
    presetMessage(`Stored “${name}”.`);
  } catch (error) { presetMessage(error instanceof Error ? error.message : String(error)); }
});
$('preset-list').addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
  const preset = b && library.value.presets.find((p) => p.id === b.dataset.id);
  if (!b || !preset) return;
  if (b.dataset.action === 'load') {
    if (!jp) return presetMessage('Switch the instrument on first.');
    await jp.recall(preset.performance); performance = preset.performance; showPerformance(performance);
    presetMessage(`Loaded “${preset.name}” into the temporary performance. WRITE stores it in the instrument.`);
  } else if (b.dataset.action === 'export') download(syx([preset]), fileName(preset.name));
  else if (b.dataset.action === 'delete') library.update((l) => ({ presets: l.presets.filter((p) => p.id !== preset.id) }));
});
$('preset-list').addEventListener('change', (e) => {
  const input = e.target as HTMLInputElement, name = input.value.trim().slice(0, 16);
  if (input.dataset.id && name) library.update((l) => ({ presets: l.presets.map((p) => (p.id === input.dataset.id ? { ...p, name } : p)) }));
});
$('preset-export-all').addEventListener('click', () => download(syx(library.value.presets), 'jp8000-presets.syx'));
$('preset-import').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement, file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const bytes = new Uint8Array(await file.arrayBuffer());
  // A file holds one or more performances, each as DT1 messages to the temporary area in block order (performanceDt1).
  const found: Performance[] = [];
  let current: Partial<Performance> = {};
  for (const m of messages(bytes)) {
    const d = parseDt1(m);
    if (!d) continue;
    if (d.at === BLOCKS.common.at && Object.keys(current).length) { if (complete(current)) found.push(current); current = {}; }
    absorb(current, d.at, d.data);
  }
  if (complete(current)) found.push(current);
  const valid = found.filter(isPerformance);
  library.update((l) => ({ presets: [...valid.map((performance) => ({ id: crypto.randomUUID(), name: nameOf(performance.common) || file.name.slice(0, 16), saved: new Date().toISOString(), performance })), ...l.presets] }));
  presetMessage(valid.length ? `Imported ${valid.length} preset${valid.length > 1 ? 's' : ''} from ${file.name}.` : `${file.name} holds no complete LT-8000 performance.`);
});

// ---- record & render ----
const takeInfo = () => { const t = session.value.take; return t ? `Take: ${t.seconds.toFixed(1)} s, ${t.events.length} messages.` : 'No take yet.'; };
session.subscribe((s) => [s.recording, s.take] as const, ([recording]) => {
  const rec = $('record');
  rec.textContent = recording ? '■ Stop' : '● Record';
  rec.setAttribute('aria-pressed', String(recording));
  df$('#take-info').text(recording ? 'Recording… play now.' : takeInfo());
  $<HTMLButtonElement>('render-wav').disabled = recording || !session.value.take;
}, { immediate: true, equals: (a, b) => a[0] === b[0] && a[1] === b[1] });
function stopRecording() {
  if (!recorder) return;
  for (const n of kb.all()) send(Uint8Array.of(0x80 | 14, n, 64));
  const take = recorder.stop(); recorder = undefined;
  if (jp) jp.ontap = undefined;
  session.update((s) => ({ ...s, recording: false, take }));
}
$('record').addEventListener('click', async () => {
  if (recorder) return stopRecording();
  if (!jp || !context) { df$('#render-message').text('Switch the instrument on first.'); return; }
  try {
    const start = await jp.capture();
    recorder = new Recorder(start, lit(latches, 42), () => context!.currentTime);
    jp.ontap = recorder.tap;
    session.set('recording', true);
  } catch (error) { df$('#render-message').text(error instanceof Error ? error.message : String(error)); }
});
const rate = $<HTMLSelectElement>('sample-rate'), tail = $<HTMLInputElement>('tail');
rate.value = String(prefs.value.sampleRate); tail.value = String(prefs.value.tail);
rate.addEventListener('change', () => prefs.set('sampleRate', Number(rate.value)));
tail.addEventListener('change', () => { const t = Math.max(0, Math.min(30, Math.round(Number(tail.value)) || 0)); tail.value = String(t); prefs.set('tail', t); });
let renderUrl = '';
$('render-wav').addEventListener('click', async () => {
  const take = session.value.take;
  if (!take) return;
  const message = (t: string) => df$('#render-message').text(t);
  const bar = $<HTMLProgressElement>('render-progress');
  try {
    firmware ??= await chooseFirmware();
    $<HTMLButtonElement>('render-wav').disabled = true; bar.hidden = false; bar.value = 0; $('render-result').hidden = true;
    message('Rendering offline…');
    const worker = new Worker(new URL('./render-worker.js', location.href), { type: 'module' });
    const job: RenderJob = { firmware: firmware.bytes.slice(), verified: firmware.verified, assetBase: assetBase.href, take, sampleRate: prefs.value.sampleRate, tail: prefs.value.tail };
    const started = Date.now();
    const result = await new Promise<ArrayBuffer>((resolve, reject) => {
      worker.onmessage = ({ data }) => { if (data.error) reject(new Error(data.error)); else if (data.wav) resolve(data.wav); else bar.value = data.progress; };
      worker.onerror = (e) => reject(new Error(e.message || 'The render worker failed.'));
      worker.postMessage(job, [job.firmware.buffer]);
    }).finally(() => worker.terminate());
    if (renderUrl) URL.revokeObjectURL(renderUrl);
    renderUrl = URL.createObjectURL(new Blob([result], { type: 'audio/wav' }));
    $<HTMLAudioElement>('render-audio').src = renderUrl;
    const a = $<HTMLAnchorElement>('render-download'); a.href = renderUrl; a.download = `jp8000-take-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.wav`;
    $('render-result').hidden = false;
    message(`Rendered ${(take.seconds + prefs.value.tail).toFixed(1)} s at ${prefs.value.sampleRate / 1000} kHz in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  } catch (error) { message(`Render failed: ${error instanceof Error ? error.message : error}`); }
  finally { bar.hidden = true; $<HTMLButtonElement>('render-wav').disabled = !session.value.take; }
});

// ---- demos: recordings of the best-of takes, one playing at a time ----
morph($('demo-list'), demosMarkup(bestOf as BestOf));
const demoAudio = () => $('demo-list').querySelectorAll('audio');
// play does not bubble; a capturing listener on the list hears it from every player.
$('demo-list').addEventListener('play', (e) => { for (const a of demoAudio()) if (a !== e.target) a.pause(); }, true);

// ---- routes: the instrument stays; the view below it follows the URL (defuss-dom-router, hash mode for static hosting) ----
const views = [...document.querySelectorAll<HTMLElement>('[data-view]')];
const router = createRouter({
  mode: 'hash',
  routes: [
    { id: 'play', path: '/' }, { id: 'demos', path: '/demos' }, { id: 'presets', path: '/presets' }, { id: 'render', path: '/render' },
    { id: 'setup', path: '/setup' }, { id: 'guide', path: '/guide' }, { id: 'missing', path: '*' },
  ],
  prepare: ({ to }) => ({
    commit() {
      for (const v of views) v.hidden = v.dataset.view !== to.routeId;
      // A hidden player cannot be stopped, so leaving the view stops it.
      if (to.routeId !== 'demos') for (const a of demoAudio()) a.pause();
      for (const a of document.querySelectorAll<HTMLElement>('[data-route]')) {
        if (a.dataset.route === to.routeId) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      }
    },
  }),
  afterCommit: ({ to }) => { document.title = `${to.routeId === 'play' ? 'LT-8000' : `LT-8000 · ${$(`${to.routeId}-title`)?.textContent ?? 'Not found'}`} · defuss VA Synth`; },
});
router.attachLinks(document);
void router.start();
paintLeds();
