import type { Jp8000 } from './engine.ts';
import { NUMBERS, SWITCH } from './panel.tsx';
import { KNOB_BYTES, type Block, type Performance } from '../../../src/jl8000/protocol.ts';

/**
 * After a sound change, read the temporary performance and move the knobs and sliders to it: the knobs' bytes of the
 * patch they show (KNOB_BYTES), then common (tempo), moving the knobs after each; UPPER and LOWER sync the other patch
 * when they select it. A newer change supersedes a sync in progress, after the request in flight.
 * The firmware answers a data request on its reply tick, every 140 ms, one tick after the tick that takes the request
 * from its queue (jl8000-firmware-oss src/task8.c serve_sysex_replies), so it reads the data at least 140 ms after the
 * request came. VALUE and the number buttons therefore ask with the press, about 120 ms before the display shows the
 * new sound, and for both patches at once, since the new performance may select the other part: VERIFIED in Chromium,
 * 28 of 28 such replies on the free and the original firmware equalled a read 1.5 s later (and protocol.test.ts).
 * Other changes ask when the display shows them, as data read then equals data read a second later (VERIFIED: offline
 * probe). A display change less than 50 ms before the press's first reply may have come after the firmware read the
 * data (sending that reply takes 27 ms, and the worker hands over messages in batches of up to 11 ms), so a second read
 * confirms it.
 * All the blocks a sync reads are asked at once: the firmware queues them and answers one per tick, so common (TEMPO)
 * comes a tick after the last patch instead of two (VERIFIED: in Chromium on the original firmware the TEMPO knob, the
 * only control common moves, followed the patch knobs by about 420 ms before).
 * VERIFIED: browser_check.py, a preset change moves the knobs within 450 ms, median of three (about 0.3 s here, 0.45 s
 * when the new performance selects the other part, whose reply comes a tick later; it was 0.5 s, and 1.5 s before).
 */
export function createKnobSync({ engine, shownPart, show, dragging }: {
  engine: () => Jp8000 | undefined; shownPart: () => Block; show: (p: Partial<Performance>) => void; dragging: () => boolean;
}) {
  let armed = false, displayChanged = false, generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined, disarm: ReturnType<typeof setTimeout> | undefined;
  /** The sync a press started, until its first reply: when the display last changed meanwhile. */
  let early: { generation: number; displayAt?: number } | undefined;
  const EARLY = new Set<number>([SWITCH.valueUp, SWITCH.valueDown, ...NUMBERS]);
  const CONFIRM_MS = 50;

  function schedule(delay = 450, fromPress = false) {
    clearTimeout(timer);
    const mine = ++generation;
    early = fromPress ? { generation: mine } : undefined;
    timer = setTimeout(async () => {
      const shown = shownPart(), other: Block = shown === 'upper' ? 'lower' : 'upper';
      const stale = () => mine !== generation;
      const answered = () => {
        if (early?.generation !== mine) return;
        const displayAt = early.displayAt;
        early = undefined;
        if (displayAt !== undefined && performance.now() - displayAt < CONFIRM_MS) schedule(10);
      };
      try {
        const jp = engine();
        if (!jp) return;
        if (dragging()) return schedule();
        await jp.read(fromPress ? [shown, other, 'common'] : [shown, 'common'], (p) => { if (stale()) return; show(p); answered(); },
          stale, { upper: KNOB_BYTES, lower: KNOB_BYTES }, fromPress ? 3 : 2);
      } catch { /* the next sound change asks again */ }
      finally { if (early?.generation === mine) early = undefined; }
    }, delay);
  }
  /** A syncing button pressed or released. Armed from a press until shortly after its release: the display changes
   *  while the button is still down (about 110 ms in), and a held VALUE button repeats, each step superseding the
   *  sync before. */
  function press(down: boolean, code = -1) {
    clearTimeout(disarm);
    armed = true;
    if (down) { displayChanged = false; if (EARLY.has(code)) schedule(0, true); return; }
    // A press that has not changed the display (yet), such as UPPER or LOWER; a press that asked with its press is answered.
    if (!displayChanged && !EARLY.has(code)) schedule(250);
    disarm = setTimeout(() => { armed = false; }, 600);
  }
  /** The display changed: a sync follows while a press or a program change armed it. */
  function display() {
    if (!armed) return;
    displayChanged = true;
    if (early) { early.displayAt = performance.now(); return; }
    schedule(10);
  }
  return { press, display, schedule, afterChange: () => { press(true); press(false); } };
}
