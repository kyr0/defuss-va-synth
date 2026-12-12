import type { OfflineVaSynth } from '../../../src/index.ts';
import { EDIT, singleDump } from '../../../src/virus/protocol.ts';
import type { Take } from './state.ts';

/** What the render worker needs: the firmware, the take and the output format. */
export type RenderJob = { firmware: Uint8Array; verified: boolean; assetBase: string; take: Take; sampleRate: number; tail: number };

/** Seconds of boot dropped as preroll, then of settling after the take's single goes into the edit buffer, then of
 *  lead-in before the take's first moment. VERIFIED: takes.test.ts reads the take's single back from the edit buffer
 *  after a render, and two renders of one take from the same start are identical. */
export const BOOT = 1, SETTLE = 0.5, LEAD = 0.5;
export const MAX_SECONDS = 600;

export function renderPlan(take: Pick<Take, 'seconds'>, rate: number, tail: number) {
  if (!(take.seconds > 0) || take.seconds > MAX_SECONDS) throw new RangeError(`A take lasts up to ${MAX_SECONDS} s.`);
  return { boot: Math.round(BOOT * rate), settle: Math.round(SETTLE * rate), lead: Math.round(LEAD * rate), frames: Math.round((take.seconds + tail) * rate) };
}

/**
 * Plays a take on a booted offline instrument: its single into the edit buffer, then every recorded message at its
 * time, and returns the take plus its release tail. `progress` gets the share rendered.
 */
export function renderTake(synth: OfflineVaSynth, take: Take, rate: number, tail: number, progress: (share: number) => void = () => {}) {
  const plan = renderPlan(take, rate, tail);
  synth.send(singleDump(0, EDIT, take.single));
  synth.render(plan.settle);
  const start = synth.frame + plan.lead;
  synth.schedule(take.events.map(([seconds, bytes]) => ({ frame: start + Math.round(seconds * rate), bytes: Uint8Array.from(bytes) })));
  while (synth.frame < start) synth.render(Math.min(16384, start - synth.frame));
  const left = new Float32Array(plan.frames), right = new Float32Array(plan.frames);
  for (let at = 0; at < plan.frames;) {
    const chunk = synth.render(Math.min(16384, plan.frames - at));
    left.set(chunk.left, at); right.set(chunk.right, at);
    at += chunk.left.length;
    progress(at / plan.frames);
  }
  return { left, right };
}

/** Records what the page sends, each message with its time since the take began, from the single playing then. */
export class Recorder {
  private events: [number, number[]][] = [];
  private started: number;
  constructor(private single: number[], private now: () => number) { this.started = now(); }
  tap = (bytes: Uint8Array) => {
    const t = this.now() - this.started;
    if (t <= MAX_SECONDS) this.events.push([Math.round(t * 1000) / 1000, [...bytes]]);
  };
  stop(): Take {
    return { single: this.single, events: this.events, seconds: Math.min(MAX_SECONDS, Math.max(0.1, this.now() - this.started)) };
  }
}
