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
/** Original performance patches. Each group in a score is one beat at its specified division.
 * `!` accent, `>` slide to the following note, `~` extend the last note, `-` rest. */
export declare const LA303_PRESETS: readonly La303Preset[];
