import { Reactive, createRef, morph } from 'defuss-morph';
import type { Store } from 'defuss-store';

/** Every input (the default), one input by its id, or none. */
export const ALL_INPUTS = '', NO_INPUT = 'off';
type Input = { id: string; name: string };
type Route = (data: ArrayLike<number>, channel: number) => Uint8Array | null;

/** Web MIDI access, asked for once when the instrument is switched on. It listens to every connected input unless
 *  told otherwise, so a keyboard plays without setup, and it follows inputs as devices come and go. `route` maps an
 *  input's message to what the instrument gets (each site routes to its own channels). */
export class MidiIn {
  private access: MIDIAccess | undefined;
  private id = ALL_INPUTS;
  private channel = 0;
  constructor(private send: (bytes: Uint8Array) => void, private onlist: (inputs: Input[]) => void, private route: Route) {}
  static get available() { return typeof navigator.requestMIDIAccess === 'function'; }
  async enable(): Promise<void> {
    this.access ??= await navigator.requestMIDIAccess({ sysex: false });
    this.access.onstatechange = () => { this.attach(); this.list(); };
    this.attach();
    this.list();
  }
  private list() { this.onlist([...this.access!.inputs.values()].map((i) => ({ id: i.id, name: i.name ?? i.id }))); }
  /** Listen to `id` (ALL_INPUTS, NO_INPUT or an input's id) on one channel (0 for all). */
  use(id: string, channel: number) { this.id = id; this.channel = channel; this.attach(); }
  private attach() {
    for (const input of this.access?.inputs.values() ?? []) {
      input.onmidimessage = this.id === ALL_INPUTS || input.id === this.id
        ? (e) => { const bytes = e.data && this.route(e.data, this.channel); if (bytes) this.send(bytes); }
        : null;
    }
  }
}

type MidiSession = { midi: 'off' | 'asking' | 'on' | 'unavailable' | 'denied'; midiInputs: Input[] };
type MidiPrefs = { midiInput: string; midiChannel: number };

/**
 * MIDI input for a site: the access (asked for at power-on), and its settings as a component (Firmware & MIDI view).
 * The selects are filled and set from the stores here rather than rendered from them: a select's value is the
 * chosen option, which exists only once its options do. `instrument` names the instrument in the refusal message.
 * VERIFIED: both browser_check.py play a stand-in keyboard right after power-on, then set the input to None and hear
 * nothing from it.
 */
export function createMidiInput({ session, prefs, send, route, instrument }: { session: Store<MidiSession & Record<string, unknown>>; prefs: Store<MidiPrefs & Record<string, unknown>>; send: (bytes: Uint8Array) => void; route: Route; instrument: string }) {
  const midi = new MidiIn(send, (inputs) => session.set('midiInputs', inputs), route);
  const input = createRef<HTMLSelectElement>();
  const use = () => midi.use(input.current!.value, prefs.value.midiChannel);
  const showInputs = () => {
    const select = input.current;
    if (!select) return;
    const inputs = session.value.midiInputs;
    morph(select, [<option value={ALL_INPUTS}>All inputs</option>, ...inputs.map((i) => <option value={i.id}>{i.name}</option>), <option value={NO_INPUT}>None</option>]);
    const wanted = prefs.value.midiInput;
    // A chosen keyboard that is not connected leaves the others playing until it is back.
    select.value = wanted === NO_INPUT || inputs.some((i) => i.id === wanted) ? wanted : ALL_INPUTS;
    select.disabled = session.value.midi !== 'on';
    use();
  };
  session.subscribe((s) => s.midiInputs, showInputs);
  const status = () => {
    const { midi: state, midiInputs: inputs } = session.value;
    if (state === 'on') return inputs.length ? `${inputs.length} input${inputs.length > 1 ? 's' : ''} found.` : 'No MIDI input connected.';
    if (state === 'unavailable') return 'This browser has no Web MIDI.';
    return state === 'denied' ? `MIDI access was not allowed. Allow it in the site settings and switch the ${instrument} on again.` : '';
  };

  /** MIDI is on by default: switching the instrument on asks for access once; a refusal leaves the page without it. */
  async function enable() {
    const state = session.value.midi;
    if (state === 'on' || state === 'asking') return;
    if (!MidiIn.available) { session.set('midi', 'unavailable'); return; }
    session.set('midi', 'asking');
    try { await midi.enable(); session.set('midi', 'on'); session.set('midiInputs', [...session.value.midiInputs]); }
    catch { session.set('midi', 'denied'); }
  }

  const MidiSetup = ({ note }: { note: string }) => (
    <>
      <h3 class="h4">MIDI input</h3>
      <p class="muted">{note}</p>
      <div class="row">
        <label class="label" for="midi-input">Input</label>
        <select ref={input} class="select" id="midi-input" disabled onMount={showInputs}
          onChange={() => { prefs.set('midiInput', input.current!.value); use(); }}>
          <option value={ALL_INPUTS}>All inputs</option>
        </select>
        <label class="label" for="midi-channel">Channel</label>
        <select class="select" id="midi-channel" onChange={(e: Event) => { prefs.set('midiChannel', Number((e.currentTarget as HTMLSelectElement).value)); use(); }}>
          {Array.from({ length: 17 }, (_, n) => <option value={String(n)} selected={n === prefs.value.midiChannel}>{n ? String(n) : 'All (omni)'}</option>)}
        </select>
      </div>
      <Reactive tag="p" class="muted" id="midi-status" role="status" store={session} render={status} />
    </>
  );
  return { MidiSetup, enable };
}
