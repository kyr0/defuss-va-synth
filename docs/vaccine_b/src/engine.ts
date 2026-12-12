import type { VaSynth } from '../../../src/index.ts';
import { EDIT, messages, parseSingle, requestSingle, type Single } from '../../../src/virus/protocol.ts';

/** Where the page finds the library's worker, worklet and engine (copied there by `make docs`). */
export const assetBase = new URL('./lib/', location.href);

/**
 * The running Vaccine B: one VaSynth (render worker + audio worklet) behind a gain for the master volume. Everything the
 * page sends goes through send(), so a recording sees exactly what the instrument heard. Single dumps answer read()
 * in request order, as the microcontroller handles SysEx one message after another; other messages go to `onout`.
 * VERIFIED: browser_check.py reads a bank's 128 names with all requests at once and finds 127 distinct ones.
 */
export class VaccineB {
  /** Called with every message the page sends, for recording. */
  ontap: ((bytes: Uint8Array) => void) | undefined;
  private waiting: { resolve: (s: Single) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }[] = [];
  private constructor(private synth: VaSynth, readonly gain: GainNode, private onout: (m: Uint8Array) => void) {
    synth.onmidiout = (bytes) => {
      for (const m of messages(bytes)) {
        const single = parseSingle(m);
        const next = single && this.waiting.shift();
        if (next) { clearTimeout(next.timer); next.resolve(single!); } else this.onout(m);
      }
    };
  }
  static async power(context: AudioContext, firmware: Uint8Array, verified: boolean, onout: (m: Uint8Array) => void, signal?: AbortSignal): Promise<VaccineB> {
    const { VaSynth } = await import('../../../src/index.ts');
    // Half a second of boot renders before the first audible frame, so the first note does not wait for it.
    const synth = await VaSynth.open({ context, model: 'virus-b', firmware, assetBase, allowUnverifiedFirmware: !verified, signal, prerollFrames: Math.round(0.5 * context.sampleRate) });
    const gain = new GainNode(context, { gain: 0.75 });
    synth.output.connect(gain).connect(context.destination);
    return new VaccineB(synth, gain, onout);
  }
  async send(bytes: Uint8Array, tap = true): Promise<void> {
    if (tap) this.ontap?.(bytes);
    await this.synth.send(bytes);
  }
  /** The single at bank/program; by default the edit buffer, the patch that plays. A read the instrument does not
   *  answer, cannot be sent or is cut short by close() fails, so a caller waiting on it (a bank listing) ends. */
  read(bank = 0, program = EDIT): Promise<Single> {
    return new Promise((resolve, reject) => {
      const fail = (error: Error) => { clearTimeout(timer); this.waiting = this.waiting.filter((w) => w.timer !== timer); reject(error); };
      const timer = setTimeout(() => fail(new Error('The instrument did not answer.')), 3000);
      this.waiting.push({ resolve, reject, timer });
      this.send(requestSingle(bank, program), false).catch(fail);
    });
  }
  async close(): Promise<void> {
    for (const w of this.waiting) { clearTimeout(w.timer); w.reject(new Error('The instrument was switched off.')); }
    this.waiting = [];
    await this.synth.close();
  }
}
