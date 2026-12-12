/** Original LA-303 patterns by genre and style (subgenre), written as scores; src/la303/patterns.ts parses them.
 *  VERIFIED: tests/la303/patterns.test.ts parses and encodes all 222 and plays one of every style. */
export interface La303PatternScore {
    readonly genre: 'Trance' | 'Techno' | 'House' | 'Eurodance' | 'Electro' | 'Breaks' | 'Hardcore';
    readonly style: string;
    readonly name: string;
    readonly bpm: number;
    readonly score: string;
    readonly triplet?: true;
}
export declare const LA303_PATTERN_SCORES: readonly La303PatternScore[];
