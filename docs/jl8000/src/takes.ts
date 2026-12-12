import type { Performance } from '../../../src/jl8000/protocol.ts';
import type { Take } from './state.ts';

/** What the render worker needs: the firmware, the take and the output format. */
export type RenderJob = { firmware: Uint8Array; verified: boolean; assetBase: string; take: Take; sampleRate: number; tail: number };

/** Seconds the board needs after power-on before it plays as recorded (demo/best-of.ts BOOT, free/renders.ts). */
export const BOOT = 3.5;
/** Seconds between the performance data and the first recorded moment. VERIFIED: (offline probe, MEMORY.md) one
 *  second after a program change the JL8000 still answered a note 96 ms late; from 1.37 s on within 4 ms. */
export const SETTLE = 1.5, LEAD = 2;
export const MAX_SECONDS = 600;

/** The render timeline in frames: boot (dropped as preroll), settle after the performance data, the lead-in up to
 *  the take's first moment, and the frames kept: the take and its release tail. */
export function renderPlan(take: Pick<Take, 'seconds'>, rate: number, tail: number) {
  if (!(take.seconds > 0) || take.seconds > MAX_SECONDS) throw new RangeError(`A take lasts up to ${MAX_SECONDS} s.`);
  return { boot: Math.round(BOOT * rate), settle: Math.round(SETTLE * rate), lead: Math.round(LEAD * rate), frames: Math.round((take.seconds + tail) * rate) };
}

/**
 * Records what the page sends to the instrument, each message with its time since the take began. The take
 * starts from the performance captured when recording began, and from PERFORM or PATCH mode as the LED showed.
 */
export class Recorder {
  private events: [number, number[]][] = [];
  private started = 0;
  constructor(private performance: Performance, private perform: boolean, private now: () => number) { this.started = now(); }
  tap = (bytes: Uint8Array) => {
    const t = this.now() - this.started;
    if (t <= MAX_SECONDS) this.events.push([Math.round(t * 1000) / 1000, [...bytes]]);
  };
  stop(): Take {
    const seconds = Math.min(MAX_SECONDS, Math.max(0.1, this.now() - this.started));
    return { performance: this.performance, perform: this.perform, events: this.events, seconds };
  }
}
