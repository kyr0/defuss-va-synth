/**
 * What an overlapping note does. The engine's MIDI input takes notes as the TB-03 and TD-3 do: a note that starts while
 * another is held slides to its pitch without restarting the envelopes. Played on a keyboard, fast lines overlap by a
 * few milliseconds, so every note slid and the line faded out, unlike the sequencer, where only a step marked SLIDE
 * glides. In 'retrigger' mode a note that starts while others sound first releases them, so it restarts the envelopes
 * as an unslid step does; the sustain pedal (CC 64) still slides, since the engine holds note-offs while it is down.
 * Why in the host rather than in the engine: the engine's MIDI input is qualified against the reference as it is, and
 * 'slide' keeps exactly that. The instrument facade (src/instrument.ts) and the LA-303 site both filter through it.
 * VERIFIED: tests/la303/overlap.test.ts; offline, twelve overlapping notes fell from 0.16 to 0.01 peak in slide mode
 * and stayed at 0.15-0.16 as separate notes (probe 2026-12-12).
 */
export type Overlap = 'retrigger' | 'slide';
export const OVERLAPS: readonly Overlap[] = ['retrigger', 'slide'];

/** A filter over channel messages: it returns the messages to send in place of one. */
export function createOverlap(mode: () => Overlap) {
  const sounding = new Map<number, number>(); // pitch -> status byte of its note-on, for the matching note-off
  return function route(message: Uint8Array): Uint8Array[] {
    const kind = message[0]! & 0xf0, pitch = message[1]!;
    const on = kind === 0x90 && message[2]! > 0, off = kind === 0x80 || (kind === 0x90 && message[2] === 0);
    if (!on && !off) return [message];
    if (mode() === 'slide') {
      if (on) sounding.set(pitch, message[0]!); else sounding.delete(pitch);
      return [message];
    }
    if (off) {
      // A note this filter already released has nothing left to end.
      if (!sounding.delete(pitch)) return [];
      return [message];
    }
    const released = [...sounding].map(([held, status]) => Uint8Array.of(0x80 | (status & 15), held, 0));
    sounding.clear(); sounding.set(pitch, message[0]!);
    return [...released, message];
  };
}
