/**
 * The LA-303 site. The panel presses the board's contacts (la303Key) as the instrument's own entry does; the step
 * editor writes one pattern slot's RAM directly. Why both: the panel reproduces the controller's behaviour, the editor
 * edits a slot without the physical gestures. VERIFIED: docs/la303/browser_check.py drives every view and control.
 */
import './styles.css';
import 'defuss-shadcn/dist/components/core.js';
import 'defuss-shadcn/dist/components/knob/knob.js';
import { morph } from 'defuss-morph';
import {
  LA303_PRESETS, la303Command, la303Control, la303Key, la303Memory, la303Midi, la303Patch, la303Pattern,
  type La303Patch, type La303Status, type La303Step,
} from '../../../src/index.ts';
import { Header, Footer, View, NotFound, startRouter, download, FirmwareSetup, PresetsView, type PresetActions } from '../../shared/site.tsx';
import { createMidiInput } from '../../shared/midi.tsx';
import { CONTROLS, bank, cleanSound, type UserSound, library, mergePresets, packRam, patternAt, prefs, session, unpackRam, type Control, type Sound } from './state.ts';
import { MODES, Panel, WHITE, type Dial } from './panel.tsx';
import { createAudio, assetBase } from './audio.ts';
import { createEditor } from './editor.tsx';
import { bindContacts } from './contacts.ts';

const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const err = (e: unknown) => e instanceof Error ? e.message : String(e);
const message = (s: string) => session.set('status', s);
const report = (e: unknown) => message(err(e));
const binaryFile = (name: string, value: unknown) => download(new Blob([JSON.stringify(value, null, 2)], {type:'application/json'}), name);
const initial = LA303_PRESETS[0]!;
const patch: La303Patch = {...initial.patch};
let bpm = initial.bpm, steps: La303Step[] = initial.steps.map(s => ({...s})), triplet = !!initial.triplet;
let mode = 2, track = 0, section = 0, slot = 0, running = false, leds = 0, external = false;
let selected = 'f0', selectedName = initial.name, firmware: Uint8Array | undefined;
let ram: Uint8Array | undefined, busy = false, ramTimer: number | undefined, revision = 0, renderUrl = '';
let lastContact = 0;
const batteryKey = 'defuss-la303:battery:1';
let storageError = '';
try { const stored = localStorage.getItem(batteryKey); if (stored) ram = unpackRam(stored); } catch (e) {storageError = err(e);}
const audio = createAudio({status:displayStatus, error:report, failed:e => {resetLamps(); setControls(); message('Audio stopped · ' + err(e));}});
const {Editor, refresh:refreshEditor} = createEditor(() => ({steps, triplet}), (next, swing) => {
  steps = next; triplet = swing; putPattern(); edited(); refreshEditor();
});
const sound = (): Sound => ({patch:{...patch}, steps:steps.map(s => ({...s})), bpm, triplet});
const location = () => 'Group ' + ['I','II','III','IV'][Math.floor(track / 2)] + ' · ' + (section ? 'B' : 'A') + (slot + 1);
const pitchBase = () => 0x400 + Math.floor(track / 2) * 512 + section * 256 + slot * 16;
function putPattern() {
  revision++;
  const packet = la303Pattern(Math.floor(track / 2), section, slot, steps, triplet);
  if (ram) { const at = pitchBase(); ram.set(packet.subarray(8,24), at); ram.set(packet.subarray(24,40), at + 128); }
  audio.send(packet);
}
function getPattern(memory: Uint8Array) {
  const pattern = patternAt(memory, track, section, slot);
  const bytes = la303Pattern(Math.floor(track / 2), section, slot, steps, triplet), at = pitchBase();
  // Semantically equivalent ties and slides have the same encoded nibbles. Preserve the editor's spelling.
  if (bytes.subarray(8,24).every((n,i) => n === memory[at+i]) && bytes.subarray(24,40).every((n,i) => n === memory[at+128+i])) return;
  steps = pattern.steps; triplet = pattern.triplet; edited(); refreshEditor();
}
async function refreshRam() {
  if (!audio.live) return;
  const before = revision;
  const memory = await audio.readMemory(before);
  if (revision !== before || !audio.live) return;
  ram = memory; getPattern(memory);
}
function readAfterScan() {
  clearTimeout(ramTimer);
  ramTimer = window.setTimeout(() => {void refreshRam().catch(report);}, 150);
}
function rememberRam() {
  if (!ram) return;
  try {localStorage.setItem(batteryKey, packRam(ram));} catch (e) {report(e);}
}
function displayStatus(s: La303Status, fresh: boolean) {
  leds = s.leds;
  if (fresh) running = s.running;
  for (const lamp of document.querySelectorAll<HTMLElement>('[data-led]'))
    lamp.toggleAttribute('data-lit', !!(leds & (1 << Number(lamp.dataset.led))));
  $('run').setAttribute('aria-pressed', String(running));
  if (mode === s.mode && mode >= 2 && !(leds & ((1 << 17) | (1 << 18))) && performance.now() - lastContact > 280) {
    // In normal mode the selected white key flashes and A/B lights one section lamp.
    // Wait for a single lit white key so a decaying previous lamp cannot affect selection.
    const litWhite = WHITE.filter(key => !!(leds & (1 << key)));
    const sectionBits = (leds >> 15) & 3;
    const nextSlot = litWhite.length === 1 ? WHITE.indexOf(litWhite[0]!) : slot;
    const nextSection = sectionBits === 1 ? 0 : sectionBits === 2 ? 1 : section;
    if (slot !== nextSlot || section !== nextSection) {
      slot = nextSlot; section = nextSection; revision++; $('pattern-location').textContent = location();
      if (ram) getPattern(ram);
      readAfterScan();
    }
  }
  $('voice-state').textContent = 'DAC ' + String(s.dac).padStart(2,'0') +
    ' · Gate ' + (s.gate ? 'on' : 'off') + ' · Accent ' + (s.accent ? 'on' : 'off') + ' · Slide ' + (s.slide ? 'on' : 'off');
}
function resetLamps() {
  running = false; leds = 0; $('run').setAttribute('aria-pressed','false');
  for (const lamp of document.querySelectorAll('[data-led]')) lamp.removeAttribute('data-lit');
  $('voice-state').textContent = 'Audio off';
}
function display(name: Dial) {
  if (name === 'waveform') {
    $('wave').setAttribute('aria-pressed', String(patch.waveform === 1));
    $('wave-state').textContent = patch.waveform ? 'Square' : 'Sawtooth'; return;
  }
  const value = name === 'tempo' ? bpm : name === 'mode' ? mode : name === 'track' ? track : patch[name];
  const input = $<HTMLInputElement>('p-' + name);
  // Writing back into the actively dragged shadcn knob resets the pointer origin (LS-101 regression).
  if (Number(input.value) !== value) {
    input.value = String(value);
    const knob = input.closest<HTMLElement>('.knob');
    const registry = globalThis as unknown as { df$?: {shadcn?: {knob?: {value(e: HTMLElement, v: number): void}}} };
    if (knob) registry.df$?.shadcn?.knob?.value(knob, value);
  }
  const text = name === 'tempo' ? value + ' BPM' : name === 'mode' ? MODES[value]! : name === 'track' ? 'Track ' + (value + 1) : String(value);
  input.setAttribute('aria-valuetext',text); $('v-' + name).textContent = text;
  if (name === 'mode') for (const b of document.querySelectorAll<HTMLElement>('[data-mode]')) b.setAttribute('aria-pressed', String(Number(b.dataset.mode) === mode));
  if (name === 'track') $('pattern-location').textContent = location();
}
function edited() {
  selected = 'edited'; $<HTMLSelectElement>('patch').value = selected;
  $<HTMLButtonElement>('delete-preset').disabled = true;
}
function dial(name: Dial, value: number) {
  if (name === 'track') {
    if (track === value) return;
    track = value; revision++; audio.send(la303Command('track', value));
    if (ram) getPattern(ram);
    if (audio.live) readAfterScan();
  } else if (name === 'mode') {
    if (mode === value) return;
    mode = value; audio.send(la303Command('mode',value));
  } else if (name === 'tempo') {
    if (bpm === value) return;
    bpm = value; audio.send(la303Command('tempo',value)); edited();
  } else {
    if (patch[name] === value) return;
    patch[name] = value; audio.send(la303Control(name,value)); edited();
  }
  display(name);
}
function menu() {
  const select = $<HTMLSelectElement>('patch');
  const current = new Option('Edited patch', 'edited'); current.disabled = true; select.replaceChildren(current);
  for (const genre of new Set(LA303_PRESETS.map(s => s.genre))) {
    const group = document.createElement('optgroup'); group.label = genre;
    LA303_PRESETS.forEach((s,i) => {if (s.genre === genre) group.append(new Option(s.name,'f' + i));});
    select.append(group);
  }
  if (library.value.presets.length) {
    const users = document.createElement('optgroup'); users.label = 'User presets';
    for (const p of library.value.presets) users.append(new Option(p.name, 'u:' + p.id));
    select.append(users);
  }
  select.value = selected;
  $<HTMLButtonElement>('delete-preset').disabled = !selected.startsWith('u:');
}
function loadPreset(id: string) {
  const preset = id.startsWith('u:') ? library.value.presets.find(s => s.id === id.slice(2)) : LA303_PRESETS[Number(id.slice(1))];
  if (!preset) return;
  const p = cleanSound(preset);
  Object.assign(patch,p.patch); bpm = p.bpm; triplet = !!p.triplet; steps = p.steps.map(s => ({...s}));
  selected = id; selectedName = p.name;
  for (const control of CONTROLS) display(control);
  display('tempo'); refreshEditor(); menu();
  for (const msg of la303Patch(patch)) audio.send(msg);
  audio.send(la303Command('tempo',bpm)); putPattern();
  message('Loaded ' + p.name);
}
/** Store the current sound, tempo and pattern; an existing name is replaced in place. */
async function store(name: string) {
  if (audio.live) await refreshRam();
  library.set('presets', mergePresets(library.value.presets, [cleanSound({name, ...sound()})]));
  const stored = library.value.presets.find(p => p.name === name.trim())!;
  selected = 'u:' + stored.id; selectedName = stored.name; menu();
  return 'Stored ' + stored.name;
}
async function storePreset() {
  if (!applyName()) return;
  try {
    message(await store($<HTMLInputElement>('patch-name').value.trim()));
    $<HTMLDialogElement>('patch-dialog').close();
  } catch (e) {report(e);}
}
function applyName() {
  const input = $<HTMLInputElement>('patch-name');
  input.setCustomValidity(input.value.trim() ? '' : 'Enter a preset name.');
  return input.reportValidity();
}
function openSave() {
  const input = $<HTMLInputElement>('patch-name');
  input.value = selected.startsWith('u:') ? selectedName : selectedName + ' edit';
  input.setCustomValidity(''); $<HTMLDialogElement>('patch-dialog').showModal(); input.focus(); input.select();
  if (audio.live) void refreshRam().catch(report);
}
async function importBank(file: File) {
  if (file.size > 4 * 1024 * 1024) throw new Error('Preset bank exceeds 4 MiB.');
  const imported = bank(JSON.parse(await file.text()));
  library.set('presets', mergePresets(library.value.presets, imported));
  const first = imported.length ? library.value.presets.find(p => p.name === imported[0]!.name) : undefined;
  menu(); if (first) loadPreset('u:' + first.id);
  return 'Imported ' + imported.length + ' presets';
}
const presetActions: PresetActions<UserSound> = {
  store: name => store(name || 'Untitled'),
  async load(p) { loadPreset('u:' + p.id); return 'Loaded ' + p.name; },
  syx: rows => new Blob([JSON.stringify({format:'defuss-la303-presets', version:1, presets:rows}, null, 2)], {type:'application/json'}),
  import: importBank,
};
function fileAction(e: Event, work: (file: File) => Promise<void>) {
  const input = e.currentTarget as HTMLInputElement, file = input.files?.[0]; input.value = '';
  if (file) void work(file).catch(report);
}
function setControls() {
  const live = audio.live;
  const power = $<HTMLButtonElement>('power');
  power.disabled = busy; power.setAttribute('aria-pressed',String(live));
  power.textContent = busy ? 'Please wait…' : live ? 'Audio on' : 'Enable audio';
  $<HTMLButtonElement>('run').disabled = busy;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-contact]')) b.disabled = busy || !live;
  for (const id of ['firmware-file','firmware-forget']) $<HTMLInputElement>(id).disabled = busy || live;
}
async function power() {
  if (busy) return;
  busy = true; setControls();
  if (audio.live) {
    releaseKeys(); clearTimeout(ramTimer);
    try {
      await refreshRam(); rememberRam(); message('Audio off');
    } catch (e) {message('Audio off · ' + err(e));}
    await audio.close().catch(report);
    resetLamps();
  } else {
    try {
      await audio.powerOn({...sound(), track, mode, section, slot, external, ram, firmware});
      message('Audio on'); void enable(); readAfterScan();
    } catch (e) {
      await audio.close().catch(() => undefined); resetLamps(); message('Audio unavailable · ' + err(e));
    }
  }
  busy = false; setControls();
}
async function toggleRun() {
  if (busy) return;
  if (!audio.live) await power();
  if (!audio.live) return;
  running = !running; $('run').setAttribute('aria-pressed',String(running));
  audio.fence(); audio.send(la303Command('run',Number(running)));
}
function contact(index: number, down: boolean) {
  if (!audio.live) return;
  lastContact = performance.now(); revision++;
  const normal = mode === 2 || (mode === 3 && !(leds & ((1 << 17) | (1 << 18))));
  if (down && normal && !document.querySelector('[data-contact="18"][data-held],[data-contact="17"][data-held]')) {
    const pattern = WHITE.indexOf(index);
    if (pattern >= 0) slot = pattern;
    if (index === 15 || index === 16) section = index - 15;
    $('pattern-location').textContent = location();
  }
  audio.send(la303Key(index,down));
  if (!down) readAfterScan();
}
const note = (pitch: number, down: boolean) => audio.send(new Uint8Array([down ? 0x90 : 0x80,pitch,down ? 100 : 0]));
const CC: Partial<Record<number,Control>> = {104:'tune',74:'cutoff',71:'resonance',12:'envMod',13:'decay',75:'decay',16:'accent',7:'volume',11:'volume'};
const {MidiSetup, enable} = createMidiInput({session, prefs, instrument:'LA-303',
  route: la303Midi,
  send(packet) {
    if (!audio.live) return;
    const cc = (packet[0]! & 0xf0) === 0xb0 ? CC[packet[1]!] : undefined;
    if (cc && packet.length === 3) dial(cc,packet[2]!);
    else audio.send(packet);
  },
});
let releaseKeys: () => void;
async function renderPattern() {
  const button = $<HTMLButtonElement>('render-wav'), result = $<HTMLAnchorElement>('wav-file');
  if (button.disabled) return;
  button.disabled = true; result.hidden = true;
  if (renderUrl) { URL.revokeObjectURL(renderUrl); renderUrl = ''; }
  $('render-state').textContent = 'Rendering…';
  let worker: Worker | undefined;
  try {
    if (audio.live) await refreshRam();
    worker = new Worker(new URL('./render-worker.js', document.baseURI), {type:'module'});
    const w = worker;
    const wav = await new Promise<ArrayBuffer>((resolve,reject) => {
      w.onmessage = ({data}) => {
        if (data.error) reject(new Error(data.error));
        else if (data.wav) resolve(data.wav);
        else $('render-state').textContent = 'Rendering ' + data.progress + '%';
      };
      w.onerror = e => reject(new Error(e.message || 'The audio worker failed.'));
      w.postMessage({sound:sound(), bars:Number($<HTMLSelectElement>('render-bars').value),
        rate:Number($<HTMLSelectElement>('render-rate').value), assetBase:assetBase.href, firmware});
    });
    renderUrl = URL.createObjectURL(new Blob([wav], {type:'audio/wav'}));
    result.href = renderUrl; result.download = 'LA-303-' + (selectedName.replace(/[^\w.-]+/g,'-') || 'pattern') + '-' + Date.now() + '.wav';
    result.hidden = false; $('render-state').textContent = 'WAV ready';
  } catch (e) { $('render-state').textContent = 'Render failed · ' + err(e); }
  finally { worker?.terminate(); button.disabled = false; }
}
const routes = [
  {id:'play', path:'/', label:'Instrument'}, {id:'presets', path:'/presets', label:'Presets'}, {id:'setup', path:'/setup', label:'Setup'},
  {id:'guide', path:'/guide', label:'Guide'},
];
morph($('app'), <>
  <Header name="LA-303" routes={routes} session={session}/>
  <main>
    <div class="la-strip">
      <label for="patch">Preset</label><select class="select" id="patch" onChange={(e: Event) => loadPreset((e.currentTarget as HTMLSelectElement).value)}></select>
      <button class="btn" type="button" id="save-preset" onClick={openSave}>Save…</button>
      <button class="btn" type="button" id="delete-preset" disabled onClick={() => {
        if (!selected.startsWith('u:')) return;
        const id = selected.slice(2), name = library.value.presets.find(s => s.id === id)?.name;
        library.set('presets',library.value.presets.filter(s => s.id !== id));
        edited(); menu(); message('Deleted ' + name);
      }}>Delete</button>
      <button class="btn la-audio" id="power" type="button" aria-pressed="false" onClick={() => void power()}>Enable audio</button>
    </div>
    <div class="la-unit"><Panel patch={patch} bpm={bpm} actions={{dial,toggleRun:() => void toggleRun(),wave:() => dial('waveform',1 - patch.waveform)}}/></div>
    <div class="la-readouts"><span id="wave-state">Sawtooth</span><span id="voice-state">Audio off</span></div>
    <View id="play"><Editor/></View>
    <View id="setup" title="Setup" content="la-settings">
      <MidiSetup note="MIDI notes play the bass voice. Control changes update the corresponding panel knobs."/>
      <h3>Clock</h3>
      <label><input id="external-sync" type="checkbox" onChange={(e: Event) => {external = (e.currentTarget as HTMLInputElement).checked;
        audio.send(la303Command('sync', Number(external)));}}/> Follow external MIDI clock</label>
      <h3>Battery memory</h3><p>Back up the full 3,072-nibble pattern and track memory. A backup also stays in this browser when audio is switched off.</p>
      <div class="la-file-controls"><label class="btn" for="import-memory">Restore memory…</label>
        <input class="sr-only" type="file" id="import-memory" accept=".json,application/json" onChange={(e: Event) => fileAction(e, async file => {
          if (file.size > 32768) throw new Error('Memory backup is too large.');
          const b = JSON.parse(await file.text());
          if (b?.format !== 'defuss-la303-memory' || b.version !== 1) throw new Error('Invalid controller memory backup.');
          ram = unpackRam(b.data); revision++; audio.send(la303Memory(ram)); getPattern(ram); rememberRam();
          message('Restored controller memory');
        })}/>
        <button type="button" class="btn" id="export-memory" onClick={async () => {
          try {
            if (audio.live) ram = await audio.readMemory(revision);
            if (!ram) throw new Error('Enable audio once to read the controller memory.');
            binaryFile('LA-303-memory-' + Date.now() + '.json',{format:'defuss-la303-memory',version:1,data:packRam(ram)});
          } catch (e) {report(e);}
        }}>Export memory</button></div>
      <FirmwareSetup note="Switch audio off to select a local, raw 2,048-byte controller image. The file stays in this tab."
        none="Built-in libre firmware" forget="Use built-in" session={session}
        onFile={file => void (async () => {
          if (busy || audio.live) throw new Error('Switch audio off before changing firmware.');
          if (file.size !== 2048) throw new Error('A controller ROM must contain exactly 2,048 bytes.');
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (busy || audio.live) throw new Error('Switch audio off before changing firmware.');
          firmware = bytes; session.set('firmware', file.name); message('Selected ' + file.name);
        })().catch(report)}
        onForget={() => {firmware = undefined; session.set('firmware', '');}}/>
      <h3>Render pattern</h3><p>Render the current steps and sound through the same WASM board in a separate worker.</p>
      <div class="la-form"><label>Bars <select id="render-bars">{[1,2,4,8].map(n => <option value={n}>{n}</option>)}</select></label>
        <label>Sample rate <select id="render-rate"><option value="44100">44.1 kHz</option><option value="48000">48 kHz</option></select></label>
        <button class="btn" type="button" id="render-wav" onClick={() => void renderPattern()}>Render WAV</button>
        <a id="wav-file" hidden download="">Download WAV</a><span id="render-state" role="status"></span></div>
    </View>
    <PresetsView library={library} actions={presetActions} nameLength={64} placeholder="Preset name" exportName="la303-presets.json"
      extension="json" description="User presets hold a sound, its tempo and its pattern. They stay in this browser; exchange them as a JSON bank."/>
    <View id="guide" title="Playing the LA-303" content="la-guide">
      <h3>Play</h3><p>Choose a preset and press Run / Stop to hear its pattern. Space toggles transport.
        With audio on, A W S E D F T G Y H U J K play a chromatic octave from C2. The waveform switch is above the defuss mark.</p>
      <h3>Shape the sound</h3><p>Drag a knob sideways. Hold Shift for fine adjustment or double-click to reset. Focus a knob and use the arrow keys to step it.
        Accent affects accented sequencer steps and high-velocity MIDI notes.</p>
      <h3>Program</h3><p>Use Pattern Play to select a pattern with the eight white keys. Accent and Slide select sections A and B in normal mode.
        In Pattern Write, enter pitches with Pitch Mode. Press Function to commit them to the selected pattern. Use Time Mode to enter rhythm, or edit notes, rests, ties, transpose, accents and outgoing slides in the step editor.
        Track selects the pattern group and track. The LED strip and CV readout follow the emulated board.</p>
      <h3>Store</h3><p>Save captures the current sound, tempo and selected pattern. Choose a stored name to replace it. User presets survive reloads.
        Presets renames, exports and imports them as JSON banks. Setup backs up memory, loads a local ROM, and renders the selected pattern to stereo PCM WAV.</p>
    </View>
    <NotFound/>
  </main>
  <dialog class="la-dialog" id="patch-dialog"><form onSubmit={(e: Event) => {e.preventDefault(); void storePreset();}}>
    <h2>Save preset</h2><label for="patch-name">Preset name</label>
    <input class="input" id="patch-name" required maxlength={64} onInput={(e: Event) => (e.currentTarget as HTMLInputElement).setCustomValidity('')}/>
    <p>Saving an existing user preset name replaces it.</p><div class="row"><button class="btn" type="button" onClick={() => $<HTMLDialogElement>('patch-dialog').close()}>Cancel</button>
      <button class="btn" type="submit" id="patch-confirm">Save</button></div>
  </form></dialog>
  <Footer>defuss LA-303 · Libertas Acid · <a class="link" href="../">Instrument collection</a> · <a class="link" href="https://github.com/kyr0/defuss-va-synth/tree/main/native/la303">Source on GitHub</a></Footer>
</>);
// Presets stored before they had ids get one; renames and deletes in the Presets view refresh the selector.
library.set('presets', library.value.presets.map(cleanSound));
library.subscribe(s => s.presets, presets => {
  if (selected.startsWith('u:') && !presets.some(p => 'u:' + p.id === selected)) edited();
  menu();
});
menu(); refreshEditor();
for (const name of [...CONTROLS,'tempo','track','mode'] as const) display(name);
if (ram) {getPattern(ram); menu();}
if (storageError) message('Could not restore battery memory · ' + storageError);
releaseKeys = bindContacts({contact, note, run:() => void toggleRun(), live:() => audio.live && !busy});
setControls(); startRouter({routes, name:'LA-303'});
