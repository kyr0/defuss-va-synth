/**
 * The best-of of the free LT-8000 firmware (demo/best-of.json, written by scripts/best-of.mjs): demo patterns of its
 * patches and performances and two of its demo songs, as the MIDI that selects each sound and plays it.
 *
 * Why live MIDI rather than recordings: the free image is bundled anyway, and the takes are small. VERIFIED: the 47
 * takes' JSON is 124 KB; their MP3 recordings (jp8000-firmware-oss's lt8000-oss-best-of) are 18 MB. Each take
 * selects its own patch or performance, so the page plays it on a module of its own and the keyboard's layers keep
 * their presets.
 */
export type Take = {
  id: string;
  name: string;
  /** PD pads, LD leads, BS basses, PL plucks, DR drums, SQ phrase sequences, ARP arpeggios; absent for a song. */
  category?: string;
  number: number;
  kind?: 'patch' | 'performance';
  seconds: number;
  /** The gain that brings the take's peak to -6 dBFS on the bundled image. */
  gainDb: number;
  /** [seconds from the take's start, ...MIDI bytes] */
  events: [number, ...number[]][];
};
export type BestOf = { firmwareSha256: string; source: string; patterns: Take[]; songs: Take[] };

export const categories: Record<string, string> = {
  PD: 'Pads', LD: 'Leads', BS: 'Basses', PL: 'Plucks', DR: 'Drums', SQ: 'Phrase sequences', ARP: 'Arpeggios',
};
/** Seconds of silence after the reset controllers, before the take's first event. */
export const GAP = 0.5;
/** Seconds the image needs after boot before it answers MIDI as jp8000-firmware-oss's renderer plays it. */
export const BOOT = 3.5;

/**
 * The events of one take from `start` on: All Sound Off, Reset All Controllers and All Notes Off on all 16 channels,
 * so the take does not hear the one before, then its own events after GAP. VERIFIED: jp8000-firmware-oss's
 * free/renders.ts separates its recorded takes the same way.
 */
export function takeEvents(take: Take, start: number, rate: number): { frame: number; bytes: Uint8Array }[] {
  const reset = Array.from({ length: 16 }, (_, c) => [0xb0 | c, 120, 0, 0xb0 | c, 121, 0, 0xb0 | c, 123, 0]).flatMap(
    (bytes) => [0, 3, 6].map((i) => ({ frame: start, bytes: Uint8Array.from(bytes.slice(i, i + 3)) })),
  );
  const at = (seconds: number) => start + Math.round((GAP + seconds) * rate);
  return [...reset, ...take.events.map(([time, ...bytes]) => ({ frame: at(time), bytes: Uint8Array.from(bytes) }))];
}
/** The frame after the take's last sound, for a take scheduled from `start`. */
export const takeEnd = (take: Take, start: number, rate: number) => start + Math.round((GAP + take.seconds) * rate);
/** The one line the page shows for a take. */
export function describeTake(take: Take): string {
  const length = `${take.seconds.toFixed(1)} s`;
  if (!take.category) return `Demo song ${take.number} · ${length}`;
  return `${categories[take.category] ?? take.category} · ${take.kind === 'performance' ? 'performance' : 'patch'} ${take.number} · ${length}`;
}
