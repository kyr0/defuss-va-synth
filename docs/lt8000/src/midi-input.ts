import { fromInput } from '../../../demo/midi.ts';
import { PERFORM, REMOTE } from './protocol.ts';

/**
 * A channel message from an external keyboard, routed like the LT-8000's own keyboard: notes, controllers, bend
 * and aftertouch to the Remote Control channel, program changes to the Performance Control channel (they select
 * performances). `channel` 0 listens to every channel (omni). System messages give null (demo/midi.ts).
 * VERIFIED: site.test.ts routes each message type; browser_check.py plays note 64 from a stand-in input on channel 3.
 */
export function route(data: ArrayLike<number>, channel: number): Uint8Array | null {
  const bytes = fromInput(data, channel);
  if (!bytes) return null;
  bytes[0] = bytes[0]! | ((bytes[0]! & 0xf0) === 0xc0 ? PERFORM : REMOTE);
  return bytes;
}

/** Every input (the default), one input by its id, or none. */
export const ALL_INPUTS = '', NO_INPUT = 'off';

/** Web MIDI access, asked for once when the instrument is switched on. It listens to every connected input unless
 *  told otherwise, so a keyboard plays without setup, and it follows inputs as devices come and go. */
export class MidiIn {
  private access: MIDIAccess | undefined;
  private id = ALL_INPUTS;
  private channel = 0;
  constructor(private send: (bytes: Uint8Array) => void, private onlist: (inputs: { id: string; name: string }[]) => void) {}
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
        ? (e) => { const bytes = e.data && route(e.data, this.channel); if (bytes) this.send(bytes); }
        : null;
    }
  }
}
