/** Night Transit: two bars of sixteenths over Fm, Fm7, Db and Eb. */
export const phrase = [
  65, 0, 68, 72, 0, 68, 77, 0, 65, 0, 72, 68, 75, 0, 72, 0, 61, 0, 65, 68, 73,
  0, 68, 0, 63, 0, 67, 70, 75, 70, 67, 0,
] as const;
/** The split arrangement's bass in eighths. VERIFIED: written an octave up (offline renders: 86-87 Hz for F2), as the chosen bass programs sound an octave below the key. */
export const bassline = [
  53, 0, 65, 0, 53, 0, 65, 0, 53, 0, 65, 0, 63, 0, 60, 0, 49, 0, 61, 0, 49, 0,
  61, 0, 51, 0, 63, 0, 58, 0, 63, 0,
] as const;
/** Pad chords under the melody, one per half bar, voiced below it so no key is shared with a melody note. */
export const pads = [
  [0, [53, 56, 60]],
  [8, [53, 56, 60, 63]],
  [16, [49, 53, 56]],
  [24, [51, 55, 58]],
] as const;
/** melody: the single-instrument phrase; bass: the split's lower layer; lead: the upper layer, melody over pads. */
export type Part = 'melody' | 'bass' | 'lead';
export const parts: readonly Part[] = ['melody', 'bass', 'lead'];

type Chord = readonly [step: number, notes: readonly number[]];
/**
 * Programs (1-based) that suit a phrase on one instrument: the lead plays the melody in single mode and over the pads
 * in split mode, the bass plays the split's lower layer. bassDb and leadDb: RMS of each split part over the phrase at
 * velocity 96 (offline, 48 kHz, each part in a freshly booted engine), which splitLevels() turns into layer levels. bassShift and leadShift (semitones)
 * move the phrase's notes for a program that sounds in another octave than the part is written for; keys played on
 * the keyboard are not moved.
 */
export type Preset = { bass: number; lead: number; bassDb: number; leadDb: number; bassShift?: number; leadShift?: number };
/** The preset sets a phrase names: the original vendor's JL8000 presets, the free JL8000 firmware's own presets, the
 *  Virus B's, the free Virus B firmware's own presets. */
export type PresetSet = 'jp8000' | 'jp8000-free' | 'virus-b' | 'virus-b-free';
/**
 * A two-bar test phrase in sixteenth steps: the melody, the split's bass (written an octave up, like bassline) and one
 * pad chord per half bar, voiced so it shares no key with the melody notes of its half bar.
 */
export type Song = {
  id: string;
  title: string;
  style: string;
  key: string;
  bpm: number;
  melody: readonly number[];
  bass: readonly number[];
  pads: readonly Chord[];
  presets: Record<PresetSet, Preset>;
};
/** Trance bass: the root on each offbeat eighth, one root per half bar. */
const offbeat = (roots: readonly number[]) => roots.flatMap((r) => [0, 0, r, 0, 0, 0, r, 0]);
/** Eurodance bass: eighths alternating the root and its octave, one root per half bar. */
const octaves = (roots: readonly number[]) => roots.flatMap((r) => [r, 0, r + 12, 0, r, 0, r + 12, 0]);
/** Pads from one chord per half bar. */
const halves = (chords: readonly (readonly number[])[]): Chord[] => chords.map((notes, i) => [i * 8, notes]);

/**
 * VERIFIED (offline audition, one held note 1.5 s after the program change): with its shift every bass below sounds
 * an octave under its key, as the parts are written, and every JL8000 lead reaches half its level within 40 ms at
 * its key or an octave under it. Mountain King's Virus B pair is the user's choice: Bassic JS, and Prodigy JS shifted
 * to the register of the JL8000's Rave 5th, an octave under the written melody; each retriggered once in the
 * held-note audition. Every other Virus B lead and bass held its pitch within 40 cents, did not retrigger, faded at
 * least 6 dB within 0.3 s of the note-off and, with its shift, sounds at the written octave. When a second note
 * joined, every Virus B lead kept the first note's fundamental within 2 dB of its decay alone (Prodigy JS: 2.4 dB),
 * and every one has single byte 94 (HYPOTHESIS: key mode) = 0. Apart from Mountain King, each Virus B program is the
 * polyphonic candidate closest to the phrase's JL8000 program in spectral centroid per f0, decay and stereo width.
 *
 * The free JL8000 firmware's own presets ('jp8000-free') stand in for the original vendor's on the free image: per phrase a bass
 * and a polyphonic lead of the same style (the free LD leads are all monophonic, so the leads are PL plucks and keys).
 * VERIFIED (offline, this measurement method reproduces the original vendor entries: Big & Dark -14.8 dB, Bread'n Butter -17.7):
 * their bassDb and leadDb; every free bass but BS Fat Saws (OSC2 at -12) sounds at its key, where the original vendor's sound an
 * octave lower (OSC2 at -12 or oscillator shift -1), so they take bassShift -12.
 *
 * The free Virus B firmware's own presets ('virus-b-free') stand in for the Virus B's on the free image: per phrase a BS
 * bass and a polyphonic lead from bank A, the 128 singles a program change selects there (demo/presets.ts). Its LD
 * leads are monophonic but LD SawUni and LD Stab (single byte 94, key mode, 0 on both), and its PL plucks lie in bank B,
 * so the leads are those two and PD pads with a short release. VERIFIED (offline audition, 2026-12-12): every chosen
 * lead sounds within 5 cents of its key and every bass within 5 cents of an octave under it (each has its
 * sub-oscillator on), drifting less than 10 cents while held, so none takes a shift; every bass falls more than 40 dB
 * and every lead at least 6 dB within 0.3 s of the note-off; every lead reaches half its level within 40 ms, and a
 * fifth that joins a held note leaves that note's fundamental within 0.6 dB of the note alone (a fresh boot each).
 * The method above measured their bassDb and leadDb; on the Virus B it gave Night Transit's SmoothBs -13.2 dB and
 * Calliope -20.3 (entered: -20.2).
 *
 * The demo's test phrases. Night Transit and the two style studies are original to this demo; the two classics are
 * public-domain melodies (Beethoven, Symphony No. 9; Grieg, Peer Gynt) in arrangements written here. No phrase quotes
 * a copyrighted song.
 */
export const songs: readonly Song[] = [
  {
    id: 'night-transit',
    title: 'Night Transit',
    style: 'Synthwave',
    key: 'F minor',
    bpm: 136,
    melody: phrase,
    bass: bassline,
    pads,
    presets: {
      jp8000: { bass: 6, lead: 30, bassDb: -14.8, leadDb: -17.8 }, // Big & Dark, Bread'n Butter
      'jp8000-free': { bass: 121, lead: 87, bassDb: -22.4, leadDb: -19.1 }, // BS Fat Saws, PL Detuned Keys
      'virus-b': { bass: 121, lead: 3, bassDb: -13.2, leadDb: -20.2, bassShift: 12, leadShift: 12 }, // SmoothBs, Calliope
      'virus-b-free': { bass: 100, lead: 24, bassDb: -23.6, leadDb: -17.3 }, // BS SawUni, PD SoftSaw
    },
  },
  {
    id: 'ode-to-joy',
    title: 'Ode to Joy',
    style: 'Trance · after Beethoven',
    key: 'G major',
    bpm: 138,
    // The theme's first four bars in eighths, so its I-V-I-V harmony falls on half bars (here G, D, Em, D).
    melody: [
      71, 0, 71, 0, 72, 0, 74, 0, 74, 0, 72, 0, 71, 0, 69, 0, 67, 0, 67, 0, 69, 0, 71, 0, 71, 0, 0, 69, 69, 0, 0, 0,
    ],
    bass: offbeat([55, 50, 52, 50]),
    pads: halves([
      [55, 59, 62],
      [54, 57, 62],
      [52, 55, 59],
      [54, 57, 62],
    ]),
    presets: {
      jp8000: { bass: 4, lead: 39, bassDb: -13.4, leadDb: -20.4 }, // Juno Sub Bass, Euro SAW
      'jp8000-free': { bass: 51, lead: 65, bassDb: -14.7, leadDb: -23.7, bassShift: -12 }, // BS Sub Sine, PL SSaw Pluck
      'virus-b': { bass: 121, lead: 39, bassDb: -15.9, leadDb: -6.9, bassShift: 12, leadShift: 12 }, // SmoothBs, Rough
      'virus-b-free': { bass: 89, lead: 34, bassDb: -25.4, leadDb: -20.8 }, // BS Sub, PD HiStrng
    },
  },
  {
    id: 'polar-signal',
    title: 'Polar Signal',
    style: 'Trance',
    key: 'A minor',
    bpm: 138,
    melody: [
      76, 0, 74, 76, 0, 72, 0, 69, 72, 0, 72, 69, 0, 65, 0, 69, 72, 0, 76, 79, 0, 76, 0, 72, 74, 0, 71, 74, 0, 79, 0, 76,
    ],
    bass: offbeat([57, 53, 48, 55]),
    pads: halves([
      [57, 60, 64],
      [53, 57, 60],
      [52, 55, 60],
      [55, 59, 62],
    ]),
    presets: {
      // Not Sup-Jup Lead (60): its mono switch is on, so the split's pad chords would steal the melody's voice.
      jp8000: { bass: 19, lead: 38, bassDb: -18.2, leadDb: -17.3 }, // JP-303, Waspy Synth
      'jp8000-free': { bass: 52, lead: 66, bassDb: -24.6, leadDb: -23.6, bassShift: -12 }, // BS Acid, PL Trance Pluck
      'virus-b': { bass: 107, lead: 110, bassDb: -23.4, leadDb: -15.5, leadShift: 12 }, // Hybrid, Anabolic
      'virus-b-free': { bass: 107, lead: 61, bassDb: -24.6, leadDb: -18.8 }, // BS Ladder, LD SawUni
    },
  },
  {
    id: 'mountain-king',
    title: 'In the Hall of the Mountain King',
    style: 'Eurodance · after Grieg',
    key: 'B minor',
    bpm: 132,
    // The theme's opening two bars in eighths: the B minor run, then the chromatic E♯-C♯ and E-C answers.
    melody: [
      71, 0, 73, 0, 74, 0, 76, 0, 78, 0, 74, 0, 78, 0, 0, 0, 77, 0, 73, 0, 77, 0, 0, 0, 76, 0, 72, 0, 76, 0, 0, 0,
    ],
    bass: octaves([47, 47, 49, 48]),
    pads: halves([
      [59, 62, 66],
      [59, 62, 66],
      [61, 65, 68],
      [60, 64, 67],
    ]),
    presets: {
      jp8000: { bass: 10, lead: 46, bassDb: -17.2, leadDb: -18.5 }, // Juice Bass, Rave 5th
      'jp8000-free': { bass: 58, lead: 86, bassDb: -16.5, leadDb: -24.7, bassShift: -12 }, // BS Pluck Bass, PL Chord Hit
      'virus-b': { bass: 9, lead: 65, bassDb: -14.3, leadDb: -13.7, bassShift: 12, leadShift: 12 }, // Bassic, Prodigy (the user's choice)
      'virus-b-free': { bass: 92, lead: 87, bassDb: -25.7, leadDb: -21.0 }, // BS Pluck, LD Stab
    },
  },
  {
    id: 'midnight-ferry',
    title: 'Midnight Ferry',
    style: 'Eurodance',
    key: 'C minor',
    bpm: 134,
    melody: [
      72, 0, 75, 72, 0, 67, 70, 0, 72, 0, 75, 72, 0, 68, 72, 0, 70, 0, 75, 70, 0, 67, 70, 0, 74, 0, 77, 74, 0, 70, 72, 74,
    ],
    bass: octaves([48, 44, 51, 46]),
    pads: halves([
      [55, 60, 63],
      [56, 60, 63],
      [55, 58, 63],
      [53, 58, 62],
    ]),
    presets: {
      jp8000: { bass: 14, lead: 49, bassDb: -13.1, leadDb: -21.1 }, // Hard Core Bass, Wurly Piano 1
      'jp8000-free': { bass: 122, lead: 125, bassDb: -20.7, leadDb: -21.6, bassShift: -12 }, // BS Electro, PL Bright Keys
      'virus-b': { bass: 7, lead: 92, bassDb: -15.1, leadDb: -23.4, bassShift: 12 }, // Uprite, Hover
      'virus-b-free': { bass: 128, lead: 7, bassDb: -27.1, leadDb: -21.9 }, // BS Analog, PD Strings
    },
  },
];

export const noteNames = [
  'C',
  'C♯',
  'D',
  'D♯',
  'E',
  'F',
  'F♯',
  'G',
  'G♯',
  'A',
  'A♯',
  'B',
] as const;
export const noteName = (n: number) =>
  noteNames[n % 12] + (Math.floor(n / 12) - 1);
export const noteKeys = new Map(
  Object.entries({
    KeyA: 0,
    KeyW: 1,
    KeyS: 2,
    KeyE: 3,
    KeyD: 4,
    KeyF: 5,
    KeyT: 6,
    KeyG: 7,
    KeyY: 8,
    KeyH: 9,
    KeyU: 10,
    KeyJ: 11,
    KeyK: 12,
    KeyO: 13,
    KeyL: 14,
  }),
);
export type PhraseEvent = { frame: number; bytes: Uint8Array };

export function score(
  sampleRate: number,
  bpm: number,
  velocity: number,
  firstFrame: number,
  part: Part = 'melody',
  song: Song = songs[0]!,
  shift = 0,
) {
  if (
    !Number.isInteger(sampleRate) ||
    sampleRate < 8000 ||
    !Number.isFinite(bpm) ||
    bpm < 60 ||
    bpm > 200 ||
    !Number.isInteger(velocity) ||
    velocity < 1 ||
    velocity > 127 ||
    !Number.isSafeInteger(firstFrame) ||
    firstFrame < 0 ||
    !parts.includes(part) ||
    !songs.includes(song) ||
    !Number.isInteger(shift) ||
    Math.abs(shift) > 24
  )
    throw new RangeError('Invalid phrase settings');
  const step = (sampleRate * 60) / bpm / 4;
  const events: PhraseEvent[] = [];
  const play = (i: number, note: number, gate: number, level: number) => {
    const accent = i % 4 === 0 ? 1 : 0.84;
    events.push(
      {
        frame: firstFrame + Math.round(i * step),
        bytes: Uint8Array.of(0x90, note + shift, Math.max(1, Math.round(velocity * accent * level))),
      },
      {
        frame: firstFrame + Math.round((i + gate) * step),
        bytes: Uint8Array.of(0x80, note + shift, 0),
      },
    );
  };
  (part === 'bass' ? song.bass : song.melody).forEach((note, i) => {
    if (note) play(i, note, part === 'bass' ? 1.5 : 0.76, 1);
  });
  if (part === 'lead')
    for (const [at, chord] of song.pads) for (const note of chord) play(at, note, 7.9, 0.7);
  // Stable order: earlier frames first, a note-off before a note-on at the same frame.
  events.sort((a, b) => a.frame - b.frame || a.bytes[0]! - b.bytes[0]!);
  return { events, step, frames: Math.round(song.melody.length * step) };
}

/** Stereo RIFF/WAVE PCM16. Gain is the same linear output gain used in Web Audio. */
export function wav(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  gain: number,
): ArrayBuffer {
  if (
    left.length !== right.length ||
    !Number.isSafeInteger(sampleRate) ||
    sampleRate <= 0 ||
    !Number.isFinite(gain) ||
    gain < 0 ||
    left.length > (0xffffffff - 36) / 4
  )
    throw new RangeError('Invalid PCM');
  const bytes = new ArrayBuffer(44 + left.length * 4);
  const view = new DataView(bytes);
  const tag = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++)
      view.setUint8(offset + i, value.charCodeAt(i));
  };
  tag(0, 'RIFF');
  view.setUint32(4, bytes.byteLength - 8, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, bytes.byteLength - 44, true);
  function pcm(sample: number) {
    const scaled = Math.max(-1, Math.min(1, sample * gain));
    return Math.round(scaled * (scaled < 0 ? 32768 : 32767));
  }
  for (let i = 0; i < left.length; i++) {
    view.setInt16(44 + i * 4, pcm(left[i]!), true);
    view.setInt16(46 + i * 4, pcm(right[i]!), true);
  }
  return bytes;
}
