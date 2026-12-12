import { type La303PatternScore } from './pattern-library.ts';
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
export declare const LA303_PATTERNS: readonly La303PatternPreset[];
