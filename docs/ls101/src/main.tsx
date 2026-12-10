/**
 * The LS-101 page: it renders the panel and the views once and wires them to the instrument (src/ls101 through
 * VaSynth): the patch and the PATCH selector, the sequencer and arpeggio keys, MIDI and the virtual jacks, presets and
 * offline rendering. Why controls are updated in place rather than re-rendered from the patch: defuss-shadcn adds each
 * knob's dial after rendering, which a later morph would remove (as on the Vaccine B page), and writing into a knob in
 * the hand restarts its drag (display()).
 * VERIFIED: browser_check.py drives every view and the panel on the running instrument.
 */
import './styles.css';
import 'defuss-shadcn/dist/components/core.js';
import 'defuss-shadcn/dist/components/knob/knob.js';
import { morph } from 'defuss-morph';
import {
  VaSynth,
  LS101_PANEL,
  LS101_KEYS,
  LS101_INIT,
  LS101_OP,
  ls101Control,
  ls101Patch,
  ls101Pattern,
  ls101Command,
  ls101CV,
  ls101Midi,
  decodeLs101Trace,
  decodeLs101Pattern,
  type Ls101Parameter,
  type Ls101Patch,
  type Ls101Step,
} from '../../../src/index.ts';
import { createKeyboard, createLever } from '../../shared/keyboard.tsx';
import { createMidiInput } from '../../shared/midi.tsx';
import {
  Header,
  Footer,
  View,
  NotFound,
  startRouter,
  PresetsView,
  RenderView,
  renderTake,
  renderMessage,
  type PresetActions,
} from '../../shared/site.tsx';
import { Instrument, readout } from './panel.tsx';
import { cleanPreset, library, prefs, session, validPreset, type Preset, type TimedPacket } from './state.ts';
import { USER, createPatchMenu } from './patch-menu.tsx';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const assetBase = new URL('./lib/', document.baseURI);
const patch: Ls101Patch = { ...LS101_INIT };
let synth: VaSynth | undefined,
  context: AudioContext | undefined,
  timer = 0,
  recordStart: number | undefined,
  recordPending = false;
let patternReceived: (() => void) | undefined;
let stopMarker: (() => void) | undefined;
let trace: TimedPacket[] = [],
  sequence: Ls101Step[] = [],
  arp = 0,
  hold = false,
  panelClickAt = -Infinity,
  transposeKey = false,
  legato = false;
const err = (e: unknown) => (e instanceof Error ? e.message : String(e));
function send(bytes: Uint8Array) {
  if (synth) void synth.send(bytes).catch((e) => session.set('status', err(e)));
}
const press = (id: string, on: boolean) => $(id).setAttribute('aria-pressed', String(on));
function display(k: Ls101Parameter) {
  const el = $<HTMLInputElement | HTMLSelectElement>('p-' + k), text = readout(k, patch[k]);
  // A control already at the value is the one that moved: writing a knob restarts its drag at the pointer, so a knob in
  // the hand moved a step per event. VERIFIED: a 60 px drag of TUNE gave 5 steps with the write and the full range
  // without it; browser_check.py drags TUNE.
  if (el.value !== String(patch[k])) {
    el.value = String(patch[k]);
    const dial = el.closest<HTMLElement>('.knob');
    if (dial) {
      const registry = globalThis as unknown as { df$: { shadcn: { knob: { value(e: HTMLElement, v: number): void } } } };
      registry.df$.shadcn.knob.value(dial, patch[k]);
    }
  }
  $('v-' + k).textContent = text;
  el.setAttribute('aria-valuetext', text);
}
function selectPatch(p: Ls101Patch, value: string) {
  for (const k of LS101_KEYS) {
    patch[k] = p[k];
    display(k);
    send(ls101Control(k, patch[k]));
  }
  menu.show(value);
}
const menu = createPatchMenu({ library, panel: () => ({ ...patch }), load: selectPatch });
function change(k: Ls101Parameter, v: number) {
  patch[k] = v;
  display(k);
  menu.edited();
  send(ls101Control(k, v));
}
function keyboardInput(bytes: Uint8Array) {
  const k = bytes[0] >> 4;
  if (k === 11) {
    const name = LS101_KEYS.find((p) => LS101_PANEL[p].cc === bytes[1]);
    if (name) {
      const n = LS101_PANEL[name].choices.length;
      patch[name] = n ? Math.round((bytes[2] * (n - 1)) / 127) : bytes[2];
      display(name);
      menu.edited();
    }
  }
  send(bytes);
  if (k === 9 && bytes[2]) {
    if (transposeKey) {
      transposeKey = false;
      press('transpose-key', false);
      send(ls101Command('transposeKey', 0));
    }
    if (legato) {
      legato = false;
      press('legato', false);
      send(ls101Command('legato', 0));
    }
    if (synth) send(ls101Command('readPattern'));
  }
}
const kb = createKeyboard({
  send: keyboardInput,
  channel: 0,
  low: 53,
  count: 32,
  octave: () => prefs.value.octave,
  setOctave: (v) => prefs.set('octave', v),
});
const Lever = createLever(keyboardInput, 0);
const midi = createMidiInput({ session, prefs, send: keyboardInput, route: ls101Midi, instrument: 'LS-101' });
function receive(data: Uint8Array) {
  for (let i = 0; i < data.length;) {
    const end = data.indexOf(0xf7, i);
    if (end < 0) return;
    const packet = data.subarray(i, end + 1);
    i = end + 1;
    const event = decodeLs101Trace(packet);
    if (!event) {
      const steps = decodeLs101Pattern(packet);
      if (steps) { sequence = steps; patternReceived?.(); }
      continue;
    }
    const b = event.bytes;
    if (b[0] === 0xf0 && b[4] === LS101_OP.mark) {
      recordPending = false;
      if (b[5]) {
        recordStart = event.frame;
        session.set('recording', true);
      } else if (recordStart !== undefined && context) {
        const rate = context.sampleRate,
          start = recordStart;
        session.update((s) => ({
          ...s,
          recording: false,
          take: { rate, start, end: event.frame, seconds: (event.frame - start) / rate, events: trace.slice() },
        }));
        recordStart = undefined;
        stopMarker?.();
      }
    } else trace.push([event.frame, Array.from(b)]);
  }
}
function inspect() {
  if (!synth) return;
  if (session.value.power !== 'on') return;
  if (synth.failure) {
    const msg = synth.failure.message;
    void stopAudio().then(() => session.set('status', msg));
    return;
  }
  const st = synth.stats();
  if (st.steps === undefined) return;
  press('load', !!st.loading);
  for (const id of ['rest', 'tie', 'legato']) $<HTMLButtonElement>(id).disabled = !st.loading;
  // Entry that ended without Load (step 100): release a pending Legato, the HOLD contact, so Hold taps work again.
  if (!st.loading && legato) {
    legato = false;
    press('legato', false);
    send(ls101Command('legato', 0));
  }
  press('play', !!st.playing);
  // The controller changes Hold and the arpeggio itself (Load clears HOLD), so the page adopts the device's state, except
  // right after its own click: stats arrive at most every 250 ms (src/transport/worker.ts), and two periods later they
  // already show the click's effect.
  if (performance.now() - panelClickAt > 600) {
    hold = !!st.panelHold;
    arp = st.arp ?? 0;
  }
  press('hold', hold);
  for (const [i, id] of ['up', 'down', 'updown'].entries()) press(id, arp === i + 1);
  $('sequence-status').textContent = st.loading
    ? `Load · ${st.writeStep} / 100`
    : st.playing
      ? `Step ${st.step + 1} / ${st.steps}`
      : `${st.steps} / 100 steps`;
  $('voice-status').textContent = st.voiceGate ? 'Gate open' : 'Gate closed';
  $('transpose-status').textContent = `Transpose ${st.keyTranspose} st`;
  $('lfo-lamp').toggleAttribute('data-on', !!st.lfoLamp);
  $('cv-out').textContent = `${st.cvOutVolts.toFixed(3)} V CV · ${st.gateOutVolts} V gate`;
}
function refreshPower() {
  const state = session.value.power,
    button = $<HTMLButtonElement>('power');
  button.disabled = state === 'booting';
  button.title = state === 'on' ? 'Stop audio' : state === 'booting' ? 'Starting…' : 'Start audio';
  button.setAttribute('aria-label', button.title);
  press('power', state === 'on');
  for (const id of [
    'load',
    'play',
    'rest',
    'tie',
    'legato',
    'up',
    'down',
    'updown',
    'hold',
    'transpose-key',
    'clock-pulse',
  ])
    $<HTMLButtonElement>(id).disabled = state !== 'on';
}
async function startAudio() {
  if (session.value.power !== 'off') return;
  session.set('power', 'booting');
  session.set('status', 'Starting audio…');
  refreshPower();
  try {
    context = new AudioContext({ latencyHint: 'interactive' });
    await context.resume();
    const clock = Number($<HTMLSelectElement>('clock-source').value);
    const messages = [
      ls101Command('trace', 1),
      ...ls101Patch(patch),
      ls101Pattern(sequence),
      ls101Command('clockSource', clock),
    ];
    synth = await VaSynth.open({
      model: 'ls101',
      context,
      assetBase,
      latencyFrames: 1024,
      initialEvents: messages.map((bytes) => ({ frame: 0, bytes })),
    });
    trace = [];
    synth.onmidiout = receive;
    synth.output.connect(context.destination);
    if ($<HTMLInputElement>('cv-connected').checked) send(ls101CV(Number($<HTMLInputElement>('cv-input').value)));
    send(ls101Command('gate', Number($<HTMLSelectElement>('gate-input').value)));
    session.set('power', 'on');
    session.set('status', `Audio on · ${context.sampleRate / 1000} kHz`);
    timer = window.setInterval(inspect, 90);
    void midi.enable();
  } catch (e) {
    await stopAudio();
    session.set('status', err(e));
  }
  refreshPower();
}
async function stopAudio() {
  session.set('power', 'booting');
  refreshPower();
  if (synth && context?.state === 'running' && (recordStart !== undefined || recordPending) && !synth.failure) {
    // VERIFIED: the worker timestamps each recording marker on consumption. Keep its output connected until acknowledgment.
    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(resolve, 300);
      stopMarker = () => {
        clearTimeout(timeout);
        resolve();
      };
      send(ls101Command('mark', 0));
    });
    stopMarker = undefined;
  }
  if (recordStart !== undefined && context && synth) {
    const end = Math.max(recordStart, synth.stats().frame),
      rate = context.sampleRate,
      start = recordStart;
    session.set('take', { rate, start, end, seconds: (end - start) / rate, events: trace.slice() });
  }
  if (synth && context?.state === 'running' && !synth.failure) {
    await new Promise<void>((resolve) => {
      const timeout=window.setTimeout(resolve,350);
      patternReceived=() => {clearTimeout(timeout);resolve();};
      send(ls101Command('readPattern'));
    });
    patternReceived=undefined;
  }
  clearInterval(timer);
  const instrument = synth,
    audio = context;
  synth = undefined;
  context = undefined;
  try {
    await instrument?.close();
    if (audio && audio.state !== 'closed') await audio.close();
  } finally {
    recordStart = undefined;
    recordPending = false;
    session.set('recording', false);
    arp = 0;
    hold = false;
    transposeKey = false;
    legato = false;
    for (const id of ['load', 'play', 'hold', 'up', 'down', 'updown', 'legato', 'transpose-key']) press(id, false);
    $('lfo-lamp').removeAttribute('data-on');
    $('voice-status').textContent = 'Gate closed';
    $('transpose-status').textContent = 'Transpose 0 st';
    $('sequence-status').textContent = `${sequence.length} / 100 steps`;
    $('cv-out').textContent = 'Audio off';
    session.set('power', 'off');
    session.set('status', 'Audio off');
    refreshPower();
  }
}
function action(id: string) {
  if (!synth) return;
  if (id === 'load' || id === 'play' || id === 'rest' || id === 'tie') {
    // A Legato still pending is the HOLD contact held down: release it before Load ends entry, or HOLD comes out engaged.
    if (id === 'load' && legato) {
      legato = false;
      press('legato', false);
      send(ls101Command('legato', 0));
    }
    send(ls101Command(id));
    send(ls101Command('readPattern'));
    return;
  }
  if (id === 'hold') {
    hold = !hold;
    panelClickAt = performance.now();
    send(ls101Command('hold', Number(hold)));
    press(id, hold);
    return;
  }
  if (id === 'legato') {
    legato = !legato;
    send(ls101Command('legato', Number(legato)));
    press(id, legato);
    return;
  }
  if (id === 'transpose-key') {
    transposeKey = !transposeKey;
    send(ls101Command('transposeKey', Number(transposeKey)));
    press(id, transposeKey);
    return;
  }
  const next = ['', 'up', 'down', 'updown'].indexOf(id);
  if (next > 0) {
    arp = arp === next ? 0 : next;
    panelClickAt = performance.now();
    send(ls101Command('arp', arp));
    for (const [i, button] of ['up', 'down', 'updown'].entries()) press(button, arp === i + 1);
  }
}
function record() {
  if (!synth) {
    renderMessage(session, 'Start audio before recording.');
    return;
  }
  if (recordPending) return;
  recordPending = true;
  send(ls101Command('mark', session.value.recording ? 0 : 1));
}
const presetActions: PresetActions<Preset> = {
  async store(name) {
    const preset = {
      id: crypto.randomUUID(),
      name: name || 'Untitled',
      saved: new Date().toISOString(),
      patch: { ...patch },
    };
    library.update((s) => ({ presets: [preset, ...s.presets] }));
    return `Stored ${preset.name}.`;
  },
  async load(p) {
    selectPatch(p.patch, USER + p.id);
    return `Loaded ${p.name}.`;
  },
  syx(rows) {
    return new Blob([JSON.stringify({ format: 'defuss-ls101-patches', version: 1, presets: rows }, null, 2)], {
      type: 'application/json',
    });
  },
  async import(file) {
    const v = JSON.parse(await file.text());
    if (
      v?.format !== 'defuss-ls101-patches' ||
      v.version !== 1 ||
      !Array.isArray(v.presets) ||
      !v.presets.every(validPreset)
    )
      throw Error('Invalid LS-101 patch bank.');
    library.update((s) => ({
      presets: [...v.presets.map(cleanPreset), ...s.presets],
    }));
    return `Imported ${v.presets.length} patches.`;
  },
};
const routes = [
  { id: 'play', path: '/', label: 'Play' },
  { id: 'presets', path: '/presets', label: 'Presets' },
  { id: 'render', path: '/render', label: 'Record & render' },
  { id: 'setup', path: '/setup', label: 'MIDI & CV' },
  { id: 'guide', path: '/guide', label: 'Guide' },
];
const pulse = (on: boolean) => send(ls101Command('clockEdge', Number(on)));
morph(
  $('app'),
  <>
    <Header name="LS-101" routes={routes} session={session} />
    <main>
      <Instrument
        patch={patch}
        keys={<kb.Keys />}
        lever={<Lever label="Bend and modulation lever" modLabel="Modulation" />}
        menu={<menu.Menu />}
        actions={{
          change,
          power: () => void (session.value.power === 'on' ? stopAudio() : startAudio()),
          action,
        }}
      />
      <div class="views">
        <View id="play" title="Play">
          <p>
            Use the keys above, play <kbd>A</kbd>–<kbd>K</kbd> on your computer, or connect a MIDI keyboard.{' '}
            <kbd>Z</kbd> and <kbd>X</kbd> shift the computer keyboard by an octave.
          </p>
          <figure class="audition">
            <figcaption>Eight-bar bassline · 126 BPM · dry output</figcaption>
            <audio
              id="bassline-demo"
              src="./demos/bassline.mp3"
              aria-label="LS-101 bassline with filter sweep"
              controls
              preload="none"
            />
          </figure>
        </View>
        <PresetsView
          library={library}
          actions={presetActions}
          nameLength={40}
          placeholder="Patch name"
          exportName="ls101-patches.json"
          extension="json"
          description="Store the panel settings in this browser or exchange them as a JSON bank."
        />
        <RenderView
          session={session}
          prefs={prefs}
          onRecord={record}
          onRender={() => void renderTake({ session, prefs, assetBase, prefix: 'ls101' })}
          description="Record the keys, panel edits and sequencer as you play. Render the take to a stereo WAV with the same WASM voice."
        />
        <View id="setup" title="MIDI and virtual jacks">
          <midi.MidiSetup note="Choose an input and channel. Pitch bend, modulation wheel and sustain pedal are supported." />
          <div class="row">
            <label for="clock-source">Sequencer clock</label>
            <select
              id="clock-source"
              class="select"
              onChange={(e: Event) =>
                send(ls101Command('clockSource', Number((e.currentTarget as HTMLSelectElement).value)))
              }
            >
              <option value="0">Internal LFO</option>
              <option value="1">External pulse</option>
              <option value="2">MIDI clock · 1/16</option>
            </select>
            <button
              type="button"
              class="btn"
              id="clock-pulse"
              onPointerDown={(e: PointerEvent) => {
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                pulse(true);
              }}
              onPointerUp={() => pulse(false)}
              onPointerCancel={() => pulse(false)}
              onKeyDown={(e: KeyboardEvent) => {
                if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) pulse(true);
              }}
              onKeyUp={(e: KeyboardEvent) => {
                if (e.key === ' ' || e.key === 'Enter') pulse(false);
              }}
            >
              Clock pulse
            </button>
          </div>
          <div class="row">
            <label>
              <input
                id="cv-connected"
                type="checkbox"
                onChange={(e: Event) =>
                  send(
                    (e.currentTarget as HTMLInputElement).checked
                      ? ls101CV(Number($<HTMLInputElement>('cv-input').value))
                      : ls101Command('disconnectCV'),
                  )
                }
              />{' '}
              Patch CV in
            </label>
            <label for="cv-input">Pitch CV (V)</label>
            <input
              class="input narrow"
              type="number"
              id="cv-input"
              min="0"
              max="7"
              step="0.001"
              value="2"
              onChange={(e: Event) => {
                const el = e.currentTarget as HTMLInputElement,
                  v = Math.max(0, Math.min(7, Number(el.value) || 0));
                el.value = String(v);
                if ($<HTMLInputElement>('cv-connected').checked) send(ls101CV(v));
              }}
            />
            <label for="gate-input">Gate in</label>
            <select
              class="select"
              id="gate-input"
              onChange={(e: Event) =>
                send(ls101Command('gate', Number((e.currentTarget as HTMLSelectElement).value)))
              }
            >
              <option value="2">Keyboard</option>
              <option value="1">High</option>
              <option value="0">Low</option>
            </select>
          </div>
          <output id="cv-out">Audio off</output>
        </View>
        <View id="guide" title="Playing the LS-101" prose>
          <h3>Make a bass patch</h3>
          <p>
            Choose Rubber bass. Open Cutoff to hear the saw, then bring it back down and raise Envelope to give
            each attack a brighter edge. Sub adds a divider locked to the oscillator.
          </p>
          <h3>Write a sequence</h3>
          <p>
            Press Load and enter notes. Rest inserts silence. Tie extends the previous pitch. Legato next joins the
            next pitch to the previous step. Press Load again, then Play. The rate slider controls playback. Press
            Load during playback to overwrite from the following step. Memory holds 100 steps.
          </p>
          <h3>Play a chord</h3>
          <p>
            Select Up, Down or Up / down and hold several keys. Hold latches the chord. Release all keys before
            entering its replacement. Key transpose arms the next key relative to middle C. Gate + trig gives the
            last key priority. Gate and LFO give the lowest key priority.
          </p>
          <h3>Clock and recording</h3>
          <p>
            External pulses advance one step per rising edge. MIDI clock advances a sixteenth every six ticks. The
            LFO keeps its own rate with either external source. Record captures events at the frame where the
            engine applies them. Rendering at the original rate reproduces the free-running phase and noise
            history.
          </p>
        </View>
        <NotFound />
      </div>
    </main>
    <Footer>
      defuss VA Synth ·{' '}
      <a class="link" href="../">
        Instrument collection
      </a>
    </Footer>
  </>,
);
refreshPower();
for (const k of LS101_KEYS) display(k);
startRouter({
  routes,
  name: 'LS-101',
  onRoute(id) {
    if (id !== 'play') $<HTMLAudioElement>('bassline-demo').pause();
  },
});
