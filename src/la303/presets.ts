/**
 * The 24 factory presets, written as scores (one beat per group) rather than raw nibble rows, so a pattern reads as
 * music and la303Pattern() stays the single encoder. VERIFIED: tests/la303/presets.test.ts plays every preset through
 * the packaged instrument and its own sequencer.
 */
import type { La303Patch, La303Step } from './protocol.ts';

export interface La303Preset {
  readonly name: string;
  readonly genre: 'Trance' | 'Techno' | 'Eurodance' | 'Industrial';
  readonly patch: La303Patch;
  readonly steps: readonly La303Step[];
  readonly bpm: number;
  readonly triplet?: boolean;
}

type Tone = Pick<La303Patch, 'cutoff' | 'resonance' | 'envMod' | 'decay' | 'accent'>
  & Partial<Pick<La303Patch, 'tune' | 'waveform' | 'volume'>>;

const semitones: Record<string, number> = {
  C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11,
};

// Scientific pitch at the standard tuning. C2 is the low panel C without transpose;
// C3 is its top C. A slide belongs to the source step, an accent to its onset.
function readStep(token: string): La303Step {
  if (token === '-') return { key: 0, time: 'rest' };
  if (token === '~') return { key: 0, time: 'tie' };
  const match = /^([A-G]#?)([1-4])(!?)(>?)$/.exec(token);
  if (!match) throw new Error('Bad factory pattern step: ' + token);
  const semitone = semitones[match[1]];
  const octave = Number(match[2]);
  if (semitone === undefined || (octave === 4 && semitone !== 0))
    throw new Error('Pitch outside the LA-303 keyboard: ' + token);
  const topC = semitone === 0 && octave >= 3;
  return {
    key: topC ? 12 : semitone, down: octave === 1,
    up: octave >= 3 && (!topC || octave === 4),
    accent: match[3] === '!', slide: match[4] === '>',
  };
}

/** The steps of a score: one token per step, `|` between beats. `!` accent, `>` slide to the following note, `~` extend
 *  the last note, `-` rest. Throws for a token outside the keyboard, a tie without a note before it, or more steps than
 *  a pattern holds (16, or 15 in triplet time). */
export function phrase(score: string, triplet = false, name = score): readonly La303Step[] {
  const tokens = score.replaceAll('|', ' ').trim().split(/\s+/);
  const steps = tokens.map(token => Object.freeze(readStep(token)));
  if (!steps.length || steps.length > (triplet ? 15 : 16)) throw new Error('Factory pattern exceeds memory: ' + name);
  let held = false;
  for (const step of steps) {
    if (step.time === 'tie' && !held) throw new Error('A tie needs a note before it: ' + name);
    held = step.time !== 'rest';
  }
  return Object.freeze(steps);
}

function preset(genre: La303Preset['genre'], name: string, bpm: number, tone: Tone, score: string, triplet = false): La303Preset {
  const steps = phrase(score, triplet, name);
  return Object.freeze({
    genre, name, bpm, triplet, steps,
    patch: Object.freeze({ tune: 64, volume: 102, waveform: 0, ...tone }),
  });
}

/** Original performance patches. Each group in a score is one beat at its specified division.
 * `!` accent, `>` slide to the following note, `~` extend the last note, `-` rest. */
export const LA303_PRESETS: readonly La303Preset[] = Object.freeze([
  // Trance: pedal tones under broken chords; slides bridge the top of each phrase.
  preset('Trance', 'Glass Meridian', 138,
    { cutoff: 57, resonance: 85, envMod: 96, decay: 75, accent: 90 },
    'D2! D2 A2> C3 | D3! ~ A2 - | F2 D2! A2> C3 | G2! E2 C2> D2'),
  preset('Trance', 'Blue Parallax', 142,
    { cutoff: 72, resonance: 78, envMod: 71, decay: 83, accent: 77, waveform: 1 },
    'F#2! - C#3 F#2 | A2> B2 ~ C#3! | F#3! - E3 C#3 | A2 F#2! G#2> A2'),
  preset('Trance', 'Orbit in E', 136,
    { cutoff: 44, resonance: 62, envMod: 103, decay: 95, accent: 85 },
    'E2! B2 E3 - | G2 B2> D3! ~ | E2 E3! - B2 | G2> A2 B2 D2'),
  preset('Trance', 'Violet Triplet', 140,
    { cutoff: 66, resonance: 101, envMod: 88, decay: 58, accent: 92 },
    'A2! C3 E3> | G3! E3 C3 | A2! ~ D3 | E3 B2> A2', true),
  preset('Trance', 'Low Tide', 132,
    { cutoff: 39, resonance: 54, envMod: 80, decay: 112, accent: 61, waveform: 1 },
    'G1! ~ - G2 | F2> G2 ~ D2 | G1! D2 G2 - | A#2! ~ F2> G2'),
  preset('Trance', 'Skyline Echo', 145,
    { cutoff: 81, resonance: 92, envMod: 69, decay: 46, accent: 103 },
    'C2! G2 C3 D#3 | G3! - D#3> F3 | C2 G2! - C3 | A#2 G2 D#2> C2'),

  // Techno: low repeating cells; the primary variations are the rests and accent displacement.
  preset('Techno', 'Switchyard', 137,
    { cutoff: 52, resonance: 108, envMod: 99, decay: 43, accent: 108 },
    'C2! - C2 C2> | C#2 G1! - C2 | C2 - D#2! C2 | G1! - A#1> C2'),
  preset('Techno', 'Basement Relay', 130,
    { cutoff: 42, resonance: 69, envMod: 63, decay: 74, accent: 87, waveform: 1 },
    'F1! ~ - F2 | - F1! D#2> F2 | F1 - C2 - | F1! F1 G#1> A#1'),
  preset('Techno', 'Ratchet Teeth', 146,
    { cutoff: 82, resonance: 115, envMod: 82, decay: 26, accent: 104, volume: 96 },
    'D2! D2 - D2! | - F2 D2 D2 | D2! - A2> A#2 | D2! D2 C2 D2'),
  // Fifteen sixteenths move this cell one sixteenth earlier on each lap against a four-beat kick.
  preset('Techno', 'Concrete Fold', 134,
    { cutoff: 55, resonance: 93, envMod: 86, decay: 63, accent: 95 },
    'D#2! - D#2 G1 | D#2 - A1!> A#1 | D#2 D#2! - C#2 | D#2! A1 -'),
  preset('Techno', 'Three Phase', 141,
    { cutoff: 68, resonance: 87, envMod: 100, decay: 36, accent: 83, waveform: 1 },
    'B1! B1 - | D2!> F2 B1 | - B1 A1! | B1 F2> E2', true),
  preset('Techno', 'Sub Channel', 125,
    { cutoff: 34, resonance: 39, envMod: 71, decay: 89, accent: 72 },
    'A1! ~ - - | A1 - E2> G2 | A1! ~ C2 - | E2! - G1> A1'),

  // Eurodance: space on the downbeat for the kick; octave answers and major/minor hook tones.
  preset('Eurodance', 'Night Shuttle', 136,
    { cutoff: 69, resonance: 46, envMod: 83, decay: 58, accent: 78, waveform: 1 },
    '- - F2! F2 | - C3 F2! - | - - D#2! G#2 | - C3!> A#2 G2'),
  preset('Eurodance', 'Neon Chorus', 142,
    { cutoff: 80, resonance: 57, envMod: 92, decay: 70, accent: 88 },
    'E2! - B2 E3 | - G3! E3 B2 | D2! - A2 D3 | - F#3!> E3 B2'),
  preset('Eurodance', 'Metro Bounce', 132,
    { cutoff: 48, resonance: 41, envMod: 76, decay: 45, accent: 96, waveform: 1 },
    '- A1 A2! - | - A1 A2! C3 | - G1 G2! - | - E2> G2 A2!'),
  preset('Eurodance', 'Silver Lining', 128,
    { cutoff: 87, resonance: 52, envMod: 65, decay: 94, accent: 67 },
    'D2! ~ F#2 A2 | - D3! ~ A2 | G2! - B2 D3 | A2! ~ E2> F#2'),
  preset('Eurodance', 'Pulse Parade', 148,
    { cutoff: 63, resonance: 70, envMod: 84, decay: 38, accent: 94 },
    'G2! - G2 D3 | - A#2! G2 F2 | D#2! - G2 A#2 | F2 C3!> A#2 F2'),
  preset('Eurodance', 'Lift Ticket', 139,
    { cutoff: 75, resonance: 36, envMod: 100, decay: 67, accent: 63, waveform: 1 },
    '- B1 B2! | - F#2 D3 | - A1 A2! | C#3> B2 F#2', true),

  // Industrial: flat seconds, tritones and pedal notes in heavier, asymmetrical phrases.
  preset('Industrial', 'Shear Press', 118,
    { cutoff: 41, resonance: 101, envMod: 110, decay: 79, accent: 117, waveform: 1 },
    'F1! ~ - F1 | B1!> C2 F1 - | F#1! ~ F1 - | B2!> F2 F1 -'),
  preset('Industrial', 'Cold Rivet', 124,
    { cutoff: 85, resonance: 118, envMod: 73, decay: 31, accent: 114, volume: 96 },
    'C#2! - G2! C#2 | D2 - C#2 C#2! | - G1> G2 - | C#2! D2 C#2 -'),
  preset('Industrial', 'Flywheel', 110,
    { cutoff: 32, resonance: 60, envMod: 94, decay: 108, accent: 84 },
    'D1! ~ ~ - | F2!> E2 D1 - | D1! - G#1! ~ | D2 ~ C#2> D2'),
  preset('Industrial', 'Break Contact', 133,
    { cutoff: 59, resonance: 88, envMod: 50, decay: 47, accent: 111, waveform: 1 },
    'A1! - D#2 A1 | - A1! A#1> B1 | A1! - E2 A1 | - D#2! - -'),
  preset('Industrial', 'Arc Furnace', 122,
    { cutoff: 76, resonance: 107, envMod: 116, decay: 86, accent: 121, volume: 95 },
    'E2! ~ F2 | A#2!> B2 - | E1! E2 A#2 | F2!> E2 ~', true),
  // Seven steps give the repeated hammer accent a different position in every bar.
  preset('Industrial', 'Rail Hammer', 127,
    { cutoff: 45, resonance: 74, envMod: 101, decay: 39, accent: 119, waveform: 1 },
    'G1! - G1 C#2 | G1! A#1> A1'),
]);
