/**
 * The pattern library: original phrases by genre and style (pattern-library.ts), read by the factory presets' score
 * reader, so a pattern reads as music and la303Pattern() stays the single encoder. Why a separate library rather than
 * more presets: a preset fixes a sound to its phrase, while the site chooses sound and pattern independently, as the
 * instrument keeps its tone knobs apart from its pattern memory. VERIFIED: tests/la303/patterns.test.ts.
 */
import { phrase } from './presets.ts';
import { LA303_PATTERN_SCORES, type La303PatternScore } from './pattern-library.ts';
import type { La303Step } from './protocol.ts';

export type { La303PatternScore };
export interface La303PatternPreset {
  readonly genre: La303PatternScore['genre'];
  /** The subgenre, e.g. Goa or Acid House. */
  readonly style: string;
  readonly name: string;
  readonly bpm: number;
  readonly steps: readonly La303Step[];
  readonly triplet: boolean;
}

/** Every pattern of the library, in its order: by genre, then style. */
export const LA303_PATTERNS: readonly La303PatternPreset[] = Object.freeze(LA303_PATTERN_SCORES.map(p => Object.freeze({
  genre: p.genre, style: p.style, name: p.name, bpm: p.bpm, triplet: p.triplet === true,
  steps: phrase(p.score, p.triplet === true, p.name),
})));
