import type { VaSynth } from '../../../src/index.ts';
import { BLOCKS, absorb, complete, decode, messages, performanceDt1, remoteChannel, rq1, type Block, type Out, type Performance } from '../../../src/jl8000/protocol.ts';

/** Where the page finds the library's worker, worklet and engine (copied there by `make docs`). */
export const assetBase = new URL('./lib/', location.href);

/**
 * The running JL8000: one VaSynth (render worker + audio worklet) behind a gain for the VOLUME knob. Everything the
 * page sends goes through send(), so a recording sees exactly what the instrument heard.
 */
export class Jp8000 {
  /** Called with every message the page sends, for recording. */
  ontap: ((bytes: Uint8Array) => void) | undefined;
  private replies: ((out: NonNullable<Out>) => void)[] = [];
  /** `onout` gets every message the instrument sends (display, LEDs, DT1 replies, its keyboard's notes), from the
   *  boot on: it is in place before the synth hands over what it sent during open(). */
  private constructor(private synth: VaSynth, readonly gain: GainNode, private onout: (out: NonNullable<Out>) => void) {
    synth.onmidiout = (bytes) => {
      for (const m of messages(bytes)) {
        const out = decode(m);
        if (!out) continue;
        for (const listener of this.replies) listener(out);
        this.onout(out);
      }
    };
  }
  static async power(context: AudioContext, firmware: Uint8Array, verified: boolean, onout: (out: NonNullable<Out>) => void, signal?: AbortSignal): Promise<Jp8000> {
    const { VaSynth } = await import('../../../src/index.ts');
    // The boot (about 2.8 s, the greeting included) renders before the first audible frame: no boot noise, and the
    // display and LEDs the boot leaves arrive before open() returns. VERIFIED: browser_check.py reads them after power-on.
    const synth = await VaSynth.open({ context, model: 'jp8000', firmware, assetBase, allowUnverifiedFirmware: !verified, signal, prerollFrames: 4 * context.sampleRate });
    const gain = new GainNode(context, { gain: 0.75 });
    synth.output.connect(gain).connect(context.destination);
    const jp = new Jp8000(synth, gain, onout);
    await jp.send(remoteChannel(), false);
    return jp;
  }
  async send(bytes: Uint8Array, tap = true): Promise<void> {
    if (tap) this.ontap?.(bytes);
    await this.synth.send(bytes);
  }
  get failure() { return this.synth.failure; }
  /**
   * The temporary performance, one RQ1 per block, each waiting for its DT1 reply (VERIFIED: docs/jl8000/src/
   * protocol.test.ts; five requests sent at once lost replies).
   */
  /** The whole temporary performance, one block request at a time. */
  async capture(): Promise<Performance> {
    const p = await this.read(Object.keys(BLOCKS) as Block[]);
    if (!complete(p)) throw new Error('The performance data came back incomplete.');
    return p;
  }
  /**
   * Some blocks in the given order, `onblock` seeing the data so far after each one. Each request takes the firmware
   * 210-360 ms to answer, so a caller asks first for what it shows first. `stale` ends the read between blocks, for a
   * caller whose question changed. `sizes` asks for a block's first bytes only; the rest of it reads -1. The first
   * `together` blocks are asked for at once: the firmware queues the requests and answers one per reply tick, while
   * asking after each reply costs a tick more. VERIFIED: (offline probe) per-block reply times; protocol.test.ts asks
   * for two blocks at once.
   */
  async read(blocks: Block[], onblock?: (p: Partial<Performance>) => void, stale?: () => boolean, sizes: Partial<Record<Block, number>> = {}, together = 1): Promise<Partial<Performance>> {
    const p: Partial<Performance> = {};
    const asked = blocks.slice(0, together).map((name) => this.request(name, sizes[name]));
    void Promise.allSettled(asked); // a read that ends early leaves these answered or timed out, never unhandled
    for (const [i, name] of blocks.entries()) {
      if (stale?.()) break;
      p[name] = await (asked[i] ?? this.request(name, sizes[name]));
      onblock?.(p);
    }
    return p;
  }
  /**
   * One block by RQ1. A reply names its block by address, so requests for different blocks may overlap (a newer knob
   * sync need not wait for an older one's last request), while two for the same block would be ambiguous and queue.
   * VERIFIED: protocol.test.ts sends two overlapping requests and gets both blocks back.
   */
  private request(name: Block, size: number = BLOCKS[name].size): Promise<number[]> {
    const run = (this.queues[name] ?? Promise.resolve()).then(() => new Promise<number[]>((resolve, reject) => {
      const p: Partial<Performance> = {};
      const block = BLOCKS[name];
      const timer = setTimeout(() => done(new Error('The JL8000 did not answer the data request.')), 2000);
      const listener = (out: NonNullable<Out>) => {
        if (out.kind !== 'dt1' || out.at < block.at || out.at >= block.at + block.size) return;
        absorb(p, out.at, out.data);
        if (p[name]!.slice(0, size).every((v) => v >= 0)) done();
      };
      const done = (error?: Error) => { clearTimeout(timer); this.replies = this.replies.filter((l) => l !== listener); if (error) reject(error); else resolve(p[name]!); };
      this.replies.push(listener);
      this.send(rq1(block.at, size), false).catch(done);
    }));
    this.queues[name] = run.catch(() => undefined);
    return run;
  }
  private queues: Partial<Record<Block, Promise<unknown>>> = {};
  async recall(p: Performance): Promise<void> { for (const m of performanceDt1(p)) await this.send(m); }
  async close() { this.gain.disconnect(); await this.synth.close(); }
}
