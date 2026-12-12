/** Original LA-303 patterns by genre and style (subgenre), written as scores; src/la303/patterns.ts parses them.
 *  VERIFIED: tests/la303/patterns.test.ts parses and encodes all 222 and plays one of every style. */
export interface La303PatternScore {
  readonly genre: 'Trance' | 'Techno' | 'House' | 'Eurodance' | 'Electro' | 'Breaks' | 'Hardcore';
  readonly style: string;   // subgenre, e.g. 'Goa', 'Acid Techno'
  readonly name: string;    // unique across the library
  readonly bpm: number;     // integer, 60..220, typical for the style
  readonly score: string;
  readonly triplet?: true;  // only for triplet patterns
}
export const LA303_PATTERN_SCORES: readonly La303PatternScore[] = [
  // Trance / Goa: rolling sixteenths on the root with phrygian flat-second turns.
  { genre: 'Trance', style: 'Goa', name: 'Saffron Spiral', bpm: 145, score: 'E2! E2 E2 F2 | E2 E2 G2> A2 | E2! E2 E3 E2 | F2> E2 D2 E2' },
  { genre: 'Trance', style: 'Goa', name: 'Temple Circuit', bpm: 146, score: 'D2! D3 D2 D2 | D#2 D2 D3> C3 | D2! D2 A2 D2 | A#2> A2 F2 D#2' },
  { genre: 'Trance', style: 'Goa', name: 'Lotus Engine', bpm: 144, score: 'A1! A1 A2 A1 | A#1 A1 C2> D2 | A1! A2 A1 G2 | F2 E2 A#1> A1' },
  { genre: 'Trance', style: 'Goa', name: 'Monsoon Logic', bpm: 147, score: 'F#2! F#2 G2 F#2 | A2 F#2 F#3> E3 | F#2! G2 F#2 C#3 | D3> C#3 A2 G2' },
  { genre: 'Trance', style: 'Goa', name: 'Mandala Drift', bpm: 142, score: 'E2! E2 F2 | E2 G2> A2 | E2! E3 D3 | B2 F2> E2', triplet: true },
  { genre: 'Trance', style: 'Goa', name: 'Ember Sutra', bpm: 148, score: 'G1! G2 G1 G#1 | G1 G2 F2> D#2 | G1! G1 D2 G1 | G#1> G1 A#1 C2' },
  { genre: 'Trance', style: 'Goa', name: 'Banyan Pulse', bpm: 143, score: 'B1! B1 C2 B1 | B1 D2 B1 E2 | B1! C2> B1 F#2 | G2 F#2 E2> D2' },
  { genre: 'Trance', style: 'Goa', name: 'Indigo Pilgrim', bpm: 145, score: 'C#2! C#2 D2 C#2 | C#3 C#2 E2> F#2 | C#2! D2 C#2 B1' },
  { genre: 'Trance', style: 'Goa', name: 'Neon Ashram', bpm: 146, score: 'A2! A1 A1 A2 | A#2 A1 A1 C3 | A2! A1 A1 E2 | G2> F2 E2 A#1' },
  { genre: 'Trance', style: 'Goa', name: 'Comet Chant', bpm: 142, score: 'D2! D2 D#2 | D2 F2 D2 | A2! G2> F2 | D#2 D2 C3', triplet: true },

  // Trance / Psytrance: the off-beat gallop, a rest under the kick and three notes after it.
  { genre: 'Trance', style: 'Psytrance', name: 'Fractal Gallop', bpm: 145, score: '- E1 E1 E1 | - E1 E1 F1 | - E1 E1 E1 | - E1 E2 E1' },
  { genre: 'Trance', style: 'Psytrance', name: 'Spore Cascade', bpm: 146, score: '- F#1! F#1 F#1 | - F#1 F#1 G1 | - F#1! F#1 F#1 | - F#2 F#1 C#2' },
  { genre: 'Trance', style: 'Psytrance', name: 'Hollow Mantis', bpm: 147, score: '- D1 D1 D2 | - D1 D1 D#1 | - D1 D2 D1 | - D1 A1> D1' },
  { genre: 'Trance', style: 'Psytrance', name: 'Mycelium Rider', bpm: 145, score: '- G1 G1 G1 | - G1 G#1 G1 | - G1 G1 G2 | - G#1 G1 F1' },
  { genre: 'Trance', style: 'Psytrance', name: 'Quartz Serpent', bpm: 148, score: '- A1 A1 A1 | - A1 A2 A1 | - A1 A1 A#1 | - A1 E2 A1' },
  { genre: 'Trance', style: 'Psytrance', name: 'Nebula Hive', bpm: 142, score: '- C#1 C#1 C#1 | - C#1 D1 C#1 | - C#2 C#1 C#1' },
  { genre: 'Trance', style: 'Psytrance', name: 'Plasma Glyph', bpm: 144, score: '- B1 B1 | - B1 C2 | - B1 B1 | - B2 B1', triplet: true },
  { genre: 'Trance', style: 'Psytrance', name: 'Thorn Oracle', bpm: 146, score: 'E1! E1 E1 E2 | F1 E1 E1 E2 | E1! E1 G1 E1 | E1 E2 F1 E1' },
  { genre: 'Trance', style: 'Psytrance', name: 'Lucid Venom', bpm: 147, score: '- F1 F1 F1 | - F1 F2 F1 | - F#1 F1 F1 | - F1 C2> F1' },
  { genre: 'Trance', style: 'Psytrance', name: 'Static Shaman', bpm: 143, score: '- D#1 D#1 D#1 | - E1 D#1 D#1 | - D#1 D#1 A1 | - D#1 E1 D#1' },

  // Trance / Classic Trance: pedal roots under broken minor chords.
  { genre: 'Trance', style: 'Classic Trance', name: 'Glass Meridian', bpm: 138, score: 'D2! D2 A2> C3 | D3! ~ A2 - | F2 D2! A2> C3 | G2! E2 C2> D2' },
  { genre: 'Trance', style: 'Classic Trance', name: 'Violet Triplet', bpm: 140, score: 'A2! C3 E3> | G3! E3 C3 | A2! ~ D3 | E3 B2> A2', triplet: true },
  { genre: 'Trance', style: 'Classic Trance', name: 'Amber Horizon', bpm: 138, score: 'A1! A2 A1 A2 | A1 A2 E2> A2 | F1! F2 F1 F2 | G1 G2 B1> C2' },
  { genre: 'Trance', style: 'Classic Trance', name: 'Crystal Pilgrimage', bpm: 137, score: 'D2! - D2 D3 | - D2 C3> D3 | A#1! - A#1 A#2 | - C2 C3> C2' },
  { genre: 'Trance', style: 'Classic Trance', name: 'Starboard Lantern', bpm: 139, score: 'E2! B2 E3 B2 | G2 B2 D3> E3' },
  { genre: 'Trance', style: 'Classic Trance', name: 'Silken Aurora', bpm: 136, score: 'G1! G2 D2 | G2 A#2> C3 | D#2! D#3 A#2 | F2 D2> G2', triplet: true },
  { genre: 'Trance', style: 'Classic Trance', name: 'Paper Comets', bpm: 138, score: 'B1! - B1 B2 | F#2 - B1 A2> | B2! - G1 G2 | D2 - F#1! F#2' },
  { genre: 'Trance', style: 'Classic Trance', name: 'Lunar Ferry', bpm: 140, score: 'C2! C2 G2 C3 | D#3 C3 G2 C2 | G#1! G#1 D#2 G#2 | A#1> C2 G2 D#2' },

  // Trance / Uplifting: off-beat bass, chord roots moving through the bar.
  { genre: 'Trance', style: 'Uplifting', name: 'Blue Parallax', bpm: 142, score: 'F#2! - C#3 F#2 | A2> B2 ~ C#3! | F#3! - E3 C#3 | A2 F#2! G#2> A2' },
  { genre: 'Trance', style: 'Uplifting', name: 'Skyline Echo', bpm: 145, score: 'C2! G2 C3 D#3 | G3! - D#3> F3 | C2 G2! - C3 | A#2 G2 D#2> C2' },
  { genre: 'Trance', style: 'Uplifting', name: 'Zenith Ascent', bpm: 138, score: '- A1 - A2 | - A1 - A2 | - F1 - F2 | - G1 - G2' },
  { genre: 'Trance', style: 'Uplifting', name: 'Seraph Wake', bpm: 139, score: '- D2 - D2! | - D2 - D3 | - E2 - E2! | - F#2 F#3> F#2' },
  { genre: 'Trance', style: 'Uplifting', name: 'Gilded Tides', bpm: 140, score: '- G#1 G#1 G#2 | - A#1 A#1 A#2 | - C2 C2 C3 | - C2 G2> C3' },
  { genre: 'Trance', style: 'Uplifting', name: 'Aurora Covenant', bpm: 137, score: '- C2 C3 | - D2 D3 | - E2 E3! | - B2> E3', triplet: true },
  { genre: 'Trance', style: 'Uplifting', name: 'Heliotrope Rise', bpm: 138, score: '- D#2 - D#2 | - F2 - F2 | - G2 - G2! | - G2 A#2> G2' },
  { genre: 'Trance', style: 'Uplifting', name: 'Ivory Summit', bpm: 136, score: '- A#1! A#1 A#2 | - C2! C2 C3 | - D2! D2 D3 | - F2 E2> D2' },

  // Trance / Progressive Trance: hypnotic off-beat rolls that change slowly.
  { genre: 'Trance', style: 'Progressive Trance', name: 'Orbit in E', bpm: 136, score: 'E2! B2 E3 - | G2 B2> D3! ~ | E2 E3! - B2 | G2> A2 B2 D2' },
  { genre: 'Trance', style: 'Progressive Trance', name: 'Low Tide', bpm: 132, score: 'G1! ~ - G2 | F2> G2 ~ D2 | G1! D2 G2 - | A#2! ~ F2> G2' },
  { genre: 'Trance', style: 'Progressive Trance', name: 'Cobalt Drift', bpm: 132, score: '- D2 D2 D2 | - D2 D2 F2 | - D2 D2 D2 | - C2 D2 A1' },
  { genre: 'Trance', style: 'Progressive Trance', name: 'Marble Current', bpm: 134, score: '- F#1 F#2 - | F#1 F#2 - A1 | F#2 - E2> F#2' },
  { genre: 'Trance', style: 'Progressive Trance', name: 'Distant Harbor', bpm: 130, score: 'A1! - A2 - | - A1 A2 C3 | A1! - A2 - | - G1 G2> A2' },
  { genre: 'Trance', style: 'Progressive Trance', name: 'Slate Cathedral', bpm: 133, score: '- E2 E2 | - G2 E2 | - E2 E2 | - D2> E2', triplet: true },
  { genre: 'Trance', style: 'Progressive Trance', name: 'Kelp Forest', bpm: 128, score: '- C2 - C2 | - C2 D#2 C2 | - C2 - G2 | - A#1 C2 G1' },

  // Trance / Acid Trance: squelching accents, slides and octave leaps over a driving root.
  { genre: 'Trance', style: 'Acid Trance', name: 'Chrome Lotus', bpm: 140, score: 'A1! A2 A1 C3> | A2 A1! E2 A1 | G2!> A2 A1 A1 | D#2 E2!> A2 A1' },
  { genre: 'Trance', style: 'Acid Trance', name: 'Prism Venom', bpm: 142, score: 'E2! E1 E2> G2 | E2 E3! E2 D3> | E3 B2 E2! E1 | F2> E2 G2! A2' },
  { genre: 'Trance', style: 'Acid Trance', name: 'Ultraviolet Vein', bpm: 141, score: 'D2! D2> D3 D2 | C3! D2 D2> F2 | D2! A2 D3> C3 | A#2 D2! D1 D2' },
  { genre: 'Trance', style: 'Acid Trance', name: 'Mercury Ladder', bpm: 138, score: 'C2! C#2> C2 G2 | C3! C2 C2 D#2> | F2 C2! C3> C2 | C#2! C2 G1 C2' },
  { genre: 'Trance', style: 'Acid Trance', name: 'Solvent Sky', bpm: 143, score: 'G1! G2> G1 | A#1 G2! D2> | D#2 G1 G2! | F2> G2 C2', triplet: true },
  { genre: 'Trance', style: 'Acid Trance', name: 'Scorched Halo', bpm: 144, score: 'F1! F2 F1 G#1> | F2! C2 F1 F2> | D#2 F1! C3> C2 | F1 F2' },
  { genre: 'Trance', style: 'Acid Trance', name: 'Opal Corrosion', bpm: 139, score: 'B1! - B2> B1 | D2! B1 - F#2> | B2 B1! - A2 | B1> C2! B1 B2' },
  { genre: 'Trance', style: 'Acid Trance', name: 'Liquid Minaret', bpm: 140, score: 'A#1! A#2 A#1 C#2> | D#2 A#1! A#2 F2 | A#1 F#2!> F2 A#1 | G#1 A#1! C#3> A#2' },
  { genre: 'Trance', style: 'Acid Trance', name: 'Nitric Bloom', bpm: 142, score: 'F#2! F#1 F#2 F#1> | A1! F#2 F#1 C#2 | F#1! F#2> E2 F#1 | B1> C#2 F#2! F#1' },
  { genre: 'Trance', style: 'Acid Trance', name: 'Glimmer Serum', bpm: 145, score: 'D2! D3> A2 | D2 F2! D2 | C3> D3 D2! | A1 D2> D#2', triplet: true },

  // Trance / Hard Trance: dense accented octaves at full tilt.
  { genre: 'Trance', style: 'Hard Trance', name: 'Iron Paragon', bpm: 148, score: 'E1! E2 E1 E2! | E1 E2 E1! E2 | G1! G2 G1 G2! | D1 D2 D1! D2' },
  { genre: 'Trance', style: 'Hard Trance', name: 'Thunder Basilica', bpm: 150, score: 'A1! A1 A2! A1 | A1 A2! A1 A1 | C2! C2 C3! C2 | B1 B1 B2! G2' },
  { genre: 'Trance', style: 'Hard Trance', name: 'Steel Seraph', bpm: 147, score: 'D2! D2 D3 D2! | F2 D2 D3! D2 | A#1! A#1 A#2 A#1! | C2 C2 C3! A2' },
  { genre: 'Trance', style: 'Hard Trance', name: 'Forge Anthem', bpm: 149, score: 'F1! F2 F1 | F2! F1 F2 | C#2! C#3 C#2 | D#2! D#3 C2', triplet: true },
  { genre: 'Trance', style: 'Hard Trance', name: 'Granite Choir', bpm: 146, score: '- G1! G2 G1 | - G1! G2 G1 | - D#1! D#2 D#1 | - F1! F2 F1' },
  { genre: 'Trance', style: 'Hard Trance', name: 'Vortex Sentinel', bpm: 150, score: 'B1! B2 B1 B2! | B1 B2 D2! B1 | F#2! B1 B2 A2' },
  { genre: 'Trance', style: 'Hard Trance', name: 'Overdrive Psalm', bpm: 147, score: 'C2! C3 C2! C3 | D#2 C2! G2 C2 | C2! C3 C2! C3 | A#1 C2! G1> C2' },

  // Trance / Tech Trance: clipped percussive notes and displaced accents.
  { genre: 'Trance', style: 'Tech Trance', name: 'Circuit Cantor', bpm: 138, score: 'A1! - A1 A2 | - A1! - E2 | A1 - A1! G2 | - A1 C2> A1' },
  { genre: 'Trance', style: 'Tech Trance', name: 'Titanium Veil', bpm: 140, score: 'E1! E1 - E2! | - E1 E1 - | E1! - G1 E2! | - E1 D2 -' },
  { genre: 'Trance', style: 'Tech Trance', name: 'Pylon Static', bpm: 136, score: 'D2! - D2 | D3! D2 - | D2! - F2 | C3! D2 -', triplet: true },
  { genre: 'Trance', style: 'Tech Trance', name: 'Neural Tundra', bpm: 139, score: 'F#1! F#1 F#2 - | F#1! - F#1 A1 | F#1! F#1 F#2 - | E2! - C#2> F#1' },
  { genre: 'Trance', style: 'Tech Trance', name: 'Signal Monolith', bpm: 141, score: 'C#2! - C#2 C#3 | - C#2! D2 - | C#2 C#3! - G#1' },
  { genre: 'Trance', style: 'Tech Trance', name: 'Laser Liturgy', bpm: 137, score: 'G1! - G2! G1 | - G1 A#1 - | G1! - G2! G1 | - F1> G1 D2' },

  // Techno / Acid Techno: chromatic squelch, slides and accents on a low root.
  { genre: 'Techno', style: 'Acid Techno', name: 'Switchyard', bpm: 137, score: 'C2! - C2 C2> | C#2 G1! - C2 | C2 - D#2! C2 | G1! - A#1> C2' },
  { genre: 'Techno', style: 'Acid Techno', name: 'Rust Squall', bpm: 138, score: 'C2! C2 C3> C2 | D#2! C2> C#2 C2 | C2! G1 C2 C3! | A#1> C2 D#2! C2' },
  { genre: 'Techno', style: 'Acid Techno', name: 'Smelter Riot', bpm: 140, score: 'D1! D2> D1 D1 | D2! D#2 D1 F2> | D2 D1! D2 A1 | D1 C2!> D2 D1' },
  { genre: 'Techno', style: 'Acid Techno', name: 'Copper Tongue', bpm: 136, score: 'F1! F1 F2! F1> | G#1 F1 F2> F#2 | F1! F2 C2 F1 | F#1!> F1 D#2 F2' },
  { genre: 'Techno', style: 'Acid Techno', name: 'Warehouse Hydra', bpm: 139, score: 'E1! E2> E1 G1 | E2! E1 A#1> E1 | E1! E2 D2> E2 | E1 G1!' },
  { genre: 'Techno', style: 'Acid Techno', name: 'Toxic Carousel', bpm: 142, score: 'A1! A2> A1 | C2! A1 A#1> | A1 A2! G2 | E2> A1 A2', triplet: true },
  { genre: 'Techno', style: 'Acid Techno', name: 'Squelch Syndicate', bpm: 137, score: 'G1! - G1 G2> | G1! A#1 - G1 | G2!> G1 - C#2 | G1! G1 D2> G1' },
  { genre: 'Techno', style: 'Acid Techno', name: 'Lysergic Switch', bpm: 140, score: 'B1! B1 B2 B1> | C2! B1 B2> D2 | B1! B2 B1> A1 | B1 F2! B1 B2' },
  { genre: 'Techno', style: 'Acid Techno', name: 'Bunker Chemistry', bpm: 135, score: 'A#1! A#1> B1 A#1 | A#2! A#1 A#1 F2> | A#1 A#2! A#1> C#2 | A#1! E2 A#1 A#2' },
  { genre: 'Techno', style: 'Acid Techno', name: 'Pressure Drip', bpm: 144, score: 'C#2! C#2> D2 C#2 | C#3! C#2 G#1> C#2 | E2! C#2' },
  { genre: 'Techno', style: 'Acid Techno', name: 'Molten Sermon', bpm: 141, score: 'D#1! D#2 D#1> E1 | D#1 D#2! F#1 D#1 | A1!> D#2 D#1 D#1 | D#2! C#2> D#2 D#1' },
  { genre: 'Techno', style: 'Acid Techno', name: 'Feral Oscillation', bpm: 143, score: 'E2! E1> E2 | G2! E2 F2> | E2 E1! B1 | D2> E2 E1!', triplet: true },

  // Techno / Detroit: soulful dorian and minor-seventh lines with room to breathe.
  { genre: 'Techno', style: 'Detroit', name: 'Basement Relay', bpm: 130, score: 'F1! ~ - F2 | - F1! D#2> F2 | F1 - C2 - | F1! F1 G#1> A#1' },
  { genre: 'Techno', style: 'Detroit', name: 'Assembly Dawn', bpm: 128, score: 'A1! - A2 - | C2 - E2 G2 | A1! - A2 - | F#2> G2 E2 C2' },
  { genre: 'Techno', style: 'Detroit', name: 'Motor Requiem', bpm: 130, score: 'F1! - F2 G#2 | - C2 D#2 - | F1! - F2 A#2 | - C3 D2> D#2' },
  { genre: 'Techno', style: 'Detroit', name: 'Chrome Pastoral', bpm: 127, score: 'D2! ~ A2 C3 | - D2 F2 E2 | D2! ~ A2 B2 | - G2> A2 F2' },
  { genre: 'Techno', style: 'Detroit', name: 'Cobalt Factory', bpm: 131, score: 'E2! - B2 | D3 - E2 | G2! - D3 | B2> A2 G2', triplet: true },
  { genre: 'Techno', style: 'Detroit', name: 'Velvet Machinery', bpm: 129, score: 'G1! G2 - A#2 | - D2 F2 - | G1! G2 - E2 | - F2> G2 D2' },
  { genre: 'Techno', style: 'Detroit', name: 'Satellite Orchard', bpm: 133, score: 'C2! - C2 D#2 | G2 - A#2 - | C2! - C2 F2 | G#2 - G2> F2' },
  { genre: 'Techno', style: 'Detroit', name: 'Glasshouse Soul', bpm: 126, score: 'B1! - F#2 A2 | - B1 D2 - | E2! - C#2> D2' },

  // Techno / Minimal: sparse cells, long rests and ties.
  { genre: 'Techno', style: 'Minimal', name: 'Pinhole Grid', bpm: 126, score: 'A1! ~ - - | - - A1 - | - - - E2 | - A1 - -' },
  { genre: 'Techno', style: 'Minimal', name: 'Bare Lattice', bpm: 125, score: 'D2! - - - | D2 - - - | - - F2 - | - D2 ~ -' },
  { genre: 'Techno', style: 'Minimal', name: 'Quiet Mechanism', bpm: 128, score: 'G1! - - G1 | - - - - | G1 - - A#1 | - - G1 -' },
  { genre: 'Techno', style: 'Minimal', name: 'Thin Ledger', bpm: 127, score: 'C2! - - C2 | - - D#2 - | - C2 - -' },
  { genre: 'Techno', style: 'Minimal', name: 'Single Filament', bpm: 124, score: 'E1! - - | - E1 - | - - B1 | - E1 ~', triplet: true },
  { genre: 'Techno', style: 'Minimal', name: 'Grey Abacus', bpm: 129, score: 'F1! ~ ~ - | - F1 - - | - - G#1 - | F1 - - -' },
  { genre: 'Techno', style: 'Minimal', name: 'Muted Coordinates', bpm: 126, score: 'B1! - B1 - | - - - - | - B2 - - | B1 - - -' },
  { genre: 'Techno', style: 'Minimal', name: 'Hairline Echo', bpm: 130, score: 'D#2! - - D#2 | - - - G1 | - -' },

  // Techno / Hard Techno: relentless accented roots and stabbing semitones.
  { genre: 'Techno', style: 'Hard Techno', name: 'Ratchet Teeth', bpm: 146, score: 'D2! D2 - D2! | - F2 D2 D2 | D2! - A2> A#2 | D2! D2 C2 D2' },
  { genre: 'Techno', style: 'Hard Techno', name: 'Anvil Doctrine', bpm: 148, score: 'C2! C2 C2! C2 | C#2! C2 C2 C2! | C2 C2! G1 C2 | C2! C2 C#2! C2' },
  { genre: 'Techno', style: 'Hard Techno', name: 'Pneumatic Choir', bpm: 145, score: 'F1! F1 - F1! | F1 - F1! F1 | F#1! F1 - F1! | F1 F2! F1 -' },
  { genre: 'Techno', style: 'Hard Techno', name: 'Riot Turbine', bpm: 150, score: 'A1! A1 A1 A2! | A1 A1 A#1! A1 | A1! A1 A1 A2! | E2! A1 A1 A1' },
  { genre: 'Techno', style: 'Hard Techno', name: 'Kevlar Stomp', bpm: 147, score: 'D1! D1 D2! | D1 D1 D#1! | D1! D1 D2! | A1! D1 D1', triplet: true },
  { genre: 'Techno', style: 'Hard Techno', name: 'Brutalist Engine', bpm: 146, score: 'E1! E1 E2! E1 | - E1! E1 F1! | E1 E2! E1 - | E1! A#1! E1 E1' },
  { genre: 'Techno', style: 'Hard Techno', name: 'Hammerlock Pulse', bpm: 149, score: 'G1! G1 G2! G1 | G1! G#1 G1 G2! | G1 G1! D2 G1 | G1! G1' },
  { genre: 'Techno', style: 'Hard Techno', name: 'Overload District', bpm: 144, score: 'B1! - B1! B1 | B1! - C2! B1 | B1! - B1! B2 | B1! - F2! B1' },

  // Techno / Industrial: flat seconds, tritones and pedal notes in heavy, uneven phrases.
  { genre: 'Techno', style: 'Industrial', name: 'Shear Press', bpm: 118, score: 'F1! ~ - F1 | B1!> C2 F1 - | F#1! ~ F1 - | B2!> F2 F1 -' },
  { genre: 'Techno', style: 'Industrial', name: 'Cold Rivet', bpm: 124, score: 'C#2! - G2! C#2 | D2 - C#2 C#2! | - G1> G2 - | C#2! D2 C#2 -' },
  { genre: 'Techno', style: 'Industrial', name: 'Flywheel', bpm: 110, score: 'D1! ~ ~ - | F2!> E2 D1 - | D1! - G#1! ~ | D2 ~ C#2> D2' },
  { genre: 'Techno', style: 'Industrial', name: 'Break Contact', bpm: 133, score: 'A1! - D#2 A1 | - A1! A#1> B1 | A1! - E2 A1 | - D#2! - -' },
  { genre: 'Techno', style: 'Industrial', name: 'Arc Furnace', bpm: 122, score: 'E2! ~ F2 | A#2!> B2 - | E1! E2 A#2 | F2!> E2 ~', triplet: true },
  { genre: 'Techno', style: 'Industrial', name: 'Rail Hammer', bpm: 127, score: 'G1! - G1 C#2 | G1! A#1> A1' },
  { genre: 'Techno', style: 'Industrial', name: 'Smokestack Liturgy', bpm: 120, score: 'D1! ~ D#1 - | D1 G#1!> A1 D1 | - D1! ~ D#2 | G#1! - D1 -' },

  // Techno / Dub Techno: held roots that leave space for chord echoes.
  { genre: 'Techno', style: 'Dub Techno', name: 'Sub Channel', bpm: 125, score: 'A1! ~ - - | A1 - E2> G2 | A1! ~ C2 - | E2! - G1> A1' },
  { genre: 'Techno', style: 'Dub Techno', name: 'Fog Relay', bpm: 120, score: 'C2! ~ ~ - | - - - - | D#2 ~ - - | - - G1 -' },
  { genre: 'Techno', style: 'Dub Techno', name: 'Harbour Static', bpm: 118, score: 'A1! ~ ~ ~ | - - E2 ~ | - - - - | G1 ~ - -' },
  { genre: 'Techno', style: 'Dub Techno', name: 'Murmur Basin', bpm: 122, score: 'F1! ~ ~ | - - C2 | ~ - - | D#2 ~ -', triplet: true },
  { genre: 'Techno', style: 'Dub Techno', name: 'Moss Transmission', bpm: 124, score: 'D2! ~ - - | - D2 ~ - | - - A1 ~ | - - - -' },
  { genre: 'Techno', style: 'Dub Techno', name: 'Lowlight Reverie', bpm: 116, score: 'G1! ~ ~ - | - A#1 ~ - | - - D2 -' },

  // Techno / Hypnotic: one cell repeated with small displacements.
  { genre: 'Techno', style: 'Hypnotic', name: 'Concrete Fold', bpm: 134, score: 'D#2! - D#2 G1 | D#2 - A1!> A#1 | D#2 D#2! - C#2 | D#2! A1 -' },
  { genre: 'Techno', style: 'Hypnotic', name: 'Three Phase', bpm: 141, score: 'B1! B1 - | D2!> F2 B1 | - B1 A1! | B1 F2> E2', triplet: true },
  { genre: 'Techno', style: 'Hypnotic', name: 'Looping Monastery', bpm: 132, score: 'E1! E2 E1 E1 | E2 E1 E1 E2 | E1! E2 E1 E1 | E2 E1 G1 E2' },
  { genre: 'Techno', style: 'Hypnotic', name: 'Pendulum Ward', bpm: 130, score: '- A1 A1 - | A1 - A1 A2 | - A1 A1 - | A1 - C2 A2' },
  { genre: 'Techno', style: 'Hypnotic', name: 'Iris Rotation', bpm: 134, score: 'D2! D2 - D2 | F2 D2 - D2 | D2! - D2 C2 | D2' },
  { genre: 'Techno', style: 'Hypnotic', name: 'Wheel of Smoke', bpm: 131, score: 'G1! G1 G2 | G1 G1 A#1 | G1! G1 G2 | G1 F1 G1', triplet: true },
  { genre: 'Techno', style: 'Hypnotic', name: 'Mirror Corridor', bpm: 129, score: 'C#2! C#2 C#2 - | C#2 C#2 E2 - | C#2! C#2 C#2 - | C#2 B1 C#2 -' },

  // House / Acid House: the original squelch, octave jumps, slides and accents.
  { genre: 'House', style: 'Acid House', name: 'Jacking Silhouette', bpm: 124, score: 'A1! A2> A1 A1 | C2! A1 A2 - | A1 A1! E2> A1 | G1 A1! A2 C3' },
  { genre: 'House', style: 'Acid House', name: 'Wobble Parlour', bpm: 122, score: 'C2! - C3> C2 | D#2! C2 - G1 | C2 C2! A#1> C2 | - C3! G2 D#2' },
  { genre: 'House', style: 'Acid House', name: 'Basement Bloom', bpm: 125, score: 'E1! E2 - E1 | G1> A1 E1! - | E2 E1 D2! E1 | B1> C2 E1 E2!' },
  { genre: 'House', style: 'Acid House', name: 'Strobe Lemonade', bpm: 123, score: 'G1! G1> G2 G1 | - A#1! G1 G2 | D2> D#2 G1! - | F1 G1 G2! G1' },
  { genre: 'House', style: 'Acid House', name: 'Rubber Dial', bpm: 121, score: 'D2! D2 D3> D2 | - F2! D2 C3> | C2 D2! - D2 | A1> D2 D2! F2' },
  { genre: 'House', style: 'Acid House', name: 'Vinyl Mirage', bpm: 126, score: 'F1! F2> F1 G#1 | F1! - C2> F2 | F1 D#2! F1 - | F2! F1' },
  { genre: 'House', style: 'Acid House', name: 'Neon Gutter', bpm: 124, score: 'A#1! A#2> A#1 | C#2! A#1 - | A#1 F2> A#2 | G#1! A#1 C#2', triplet: true },
  { genre: 'House', style: 'Acid House', name: 'Squelch Mosaic', bpm: 127, score: 'B1! B1 B2> D3 | B1! - B1 A2> | B2 B1! - E2 | F#2> B1 B1! B2' },
  { genre: 'House', style: 'Acid House', name: 'Sweatbox Signal', bpm: 120, score: 'D#2! D#1> D#2 - | F#2! D#2 D#1 C#2> | D#2 - D#1! A#1' },
  { genre: 'House', style: 'Acid House', name: 'Lamplight Squelch', bpm: 125, score: 'G#1! - G#2 G#1 | B1!> C#2 G#1 - | G#1 G#2! D#2> G#1 | - F#2! G#1 G#2' },
  { genre: 'House', style: 'Acid House', name: 'Phosphor Groove', bpm: 122, score: 'E2! E1 E2> | G2! E2 D2 | E1! E2> B1 | D2 E2! E1', triplet: true },
  { genre: 'House', style: 'Acid House', name: 'Apricot Static', bpm: 126, score: 'C#2! C#2> C#3 C#2 | E2! C#2 - C#2 | G#1> C#2 C#3! B2 | C#2 - F#2!> E2' },

  // House / Chicago: raw jacking riffs, simple and punchy.
  { genre: 'House', style: 'Chicago', name: 'Lakeshore Jack', bpm: 122, score: 'C2! - C2 - | D#2 - C2 - | G1! - G1 - | A#1 - C2 -' },
  { genre: 'House', style: 'Chicago', name: 'Brick Lantern', bpm: 120, score: '- A1 A1 - | A2 - A1 - | - G1 G1 - | G2 - E2 -' },
  { genre: 'House', style: 'Chicago', name: 'Velour Jacker', bpm: 124, score: 'F1! F1 - F2 | - F1 G#1 - | F1! F1 - F2 | - D#2 C2 -' },
  { genre: 'House', style: 'Chicago', name: 'Turntable Gospel', bpm: 121, score: 'E1! - E2 | G1 - E2 | E1! - B1 | D2 - E2', triplet: true },
  { genre: 'House', style: 'Chicago', name: 'Rooftop Preacher', bpm: 123, score: 'D2! - D2 D3 | - D2 - C3 | D2! - D2 A2 | - F2 G2 -' },
  { genre: 'House', style: 'Chicago', name: 'Copper Elevator', bpm: 125, score: 'G1! G1 - G2 | - G1 - A#1 | C2! - G1 - | F1 - G2 G1' },
  { genre: 'House', style: 'Chicago', name: 'Sidewalk Pulse', bpm: 119, score: 'B1! - B1 D2 | - B1 - F#2 | - E2 D2 -' },
  { genre: 'House', style: 'Chicago', name: 'Midway Strut', bpm: 126, score: 'A#1! - A#2 - | A#1 - A#2 A#1 | - G#1 - G#2 | F1 - G#1> A#1' },

  // House / Deep House: warm held roots and minor-seventh colour.
  { genre: 'House', style: 'Deep House', name: 'Suede Undertow', bpm: 120, score: 'A1! ~ - C2 | - E2 ~ - | G1! ~ - A1 | - C2 B1> A1' },
  { genre: 'House', style: 'Deep House', name: 'Cedar Lounge', bpm: 122, score: 'D2! ~ - F2 | - A2 - D2 | C2! ~ - E2 | - G2 F2 -' },
  { genre: 'House', style: 'Deep House', name: 'Twilight Terrace', bpm: 118, score: 'F1! ~ C2 | - D#2 F2 | C#2! ~ G#1 | - C2 D#2', triplet: true },
  { genre: 'House', style: 'Deep House', name: 'Rosewood Hush', bpm: 121, score: 'E2! ~ ~ G2 | - B1 ~ - | C2! ~ ~ E2 | - D2 ~ -' },
  { genre: 'House', style: 'Deep House', name: 'Linen Pulse', bpm: 123, score: 'G1! ~ - A#1 | - D2 ~ F2 | - D#2 D2 -' },
  { genre: 'House', style: 'Deep House', name: 'Candlewick Groove', bpm: 124, score: 'B1! - B1 D2 | ~ - F#2 - | A1! - A1 C#2 | ~ - E2 -' },
  { genre: 'House', style: 'Deep House', name: 'Moonlit Atrium', bpm: 119, score: 'C#2! ~ - E2 | G#2 ~ - - | A1! ~ - C#2 | E2 ~ B1> C#2' },

  // House / Tech House: tight, groovy and percussive.
  { genre: 'House', style: 'Tech House', name: 'Shuffle Protocol', bpm: 126, score: 'A1! - - A1 | - A1 C2 - | A1! - - A2 | - G1 - A1' },
  { genre: 'House', style: 'Tech House', name: 'Elastic Compass', bpm: 125, score: '- D1 D2 - | D1! - - D2 | - D1 D2 - | F1! - C2 -' },
  { genre: 'House', style: 'Tech House', name: 'Pocket Swing', bpm: 127, score: 'G1! - G2 | - G1 A#1 | G1! - G2 | F1 - G1', triplet: true },
  { genre: 'House', style: 'Tech House', name: 'Snapback Ritual', bpm: 124, score: 'E1! E1 - E2 | - - E1 G1 | E1! E1 - B1 | - D2 - E1' },
  { genre: 'House', style: 'Tech House', name: 'Nickel Swagger', bpm: 128, score: 'C2! - C2 - | C2 - D#2 C2 | - C2 - G1 | A#1 - C2 -' },
  { genre: 'House', style: 'Tech House', name: 'Loft Mechanics', bpm: 126, score: 'F1! - F2 - | F1 F1 - G#1 | - F1 C2 -' },
  { genre: 'House', style: 'Tech House', name: 'Sundown Shuffle', bpm: 125, score: 'B1! - B1 B2 | - B1 - - | B1! - D2 E2 | - B1 F#1 -' },

  // House / Progressive House: rolling off-beats under slow chord changes.
  { genre: 'House', style: 'Progressive House', name: 'Coastal Cartography', bpm: 124, score: '- A1 A1 A2 | - A1 A1 A2 | - F1 F1 F2 | - G1 G1 G2' },
  { genre: 'House', style: 'Progressive House', name: 'Lantern Valley', bpm: 126, score: 'D2! - D2 - | F2 - D2 A2 | C2! - C2 - | A#1 - C2 E2' },
  { genre: 'House', style: 'Progressive House', name: 'Glacier Pathway', bpm: 122, score: '- E2 E2 | - E2 G2 | - C2 C2 | - D2 B1', triplet: true },
  { genre: 'House', style: 'Progressive House', name: 'Driftwood Signal', bpm: 127, score: '- G1 G2 G1 | - G1 G2 A#1 | - D#1 D#2 D#1 | - F1 F2 D2' },
  { genre: 'House', style: 'Progressive House', name: 'Horizon Weave', bpm: 125, score: 'B1! - - B1 | - B1 D2 - | G1! - - G1 | - A1 C#2 -' },
  { genre: 'House', style: 'Progressive House', name: 'Cirrus Avenue', bpm: 128, score: '- C#2 C#2 C#3 | - C#2 E2 - | - B1 B1 B2' },

  // House / Hard House: pumping off-beat octaves with hard accents.
  { genre: 'House', style: 'Hard House', name: 'Rave Turnstile', bpm: 145, score: '- A1 A2! A1 | - A1 A2! A1 | - A1 A2! A1 | - C2 C3! A2' },
  { genre: 'House', style: 'Hard House', name: 'Strobe Parliament', bpm: 148, score: '- D2! D3 - | - D2! D3 - | - F2! F3 - | - C2! C3 -' },
  { genre: 'House', style: 'Hard House', name: 'Turbo Pavilion', bpm: 142, score: 'E1! E2 - E2 | E1! E2 - E2 | G1! G2 - G2 | D1! D2 - D2' },
  { genre: 'House', style: 'Hard House', name: 'Neon Stampede', bpm: 150, score: 'G1! G2 G2 | - G2! G1 | A#1! A#2 A#2 | - F2! G2', triplet: true },
  { genre: 'House', style: 'Hard House', name: 'Gatecrash Carnival', bpm: 146, score: '- F#1 F#2! - | F#1 F#2! - F#2 | - F#1 F#2! - | E1 E2! - C#2' },
  { genre: 'House', style: 'Hard House', name: 'Laser Barricade', bpm: 144, score: '- B1 B2! B1 | - B1 B2! D2 | - A1 A2! A1' },

  // House / Filter House: disco octaves made for a sweeping cutoff.
  { genre: 'House', style: 'Filter House', name: 'Glitterball Sweep', bpm: 124, score: 'A1! A2 - A1 | A2 - A1 A2 | D2! D3 - D2 | E2 - E3 E2' },
  { genre: 'House', style: 'Filter House', name: 'Satin Cutoff', bpm: 122, score: 'F1! - F2 F1 | - F2 F1 - | A#1! - A#2 A#1 | - C2 C3 -' },
  { genre: 'House', style: 'Filter House', name: 'Sequin Riviera', bpm: 125, score: 'C2! C3 - | C2 C3 - | G1! G2 - | A1 A2 -', triplet: true },
  { genre: 'House', style: 'Filter House', name: 'Parquet Shimmer', bpm: 123, score: 'D2! D3 D2 - | D2 D3 - D2 | B1! B2 B1 - | G1 G2 A1 A2' },
  { genre: 'House', style: 'Filter House', name: 'Champagne Veranda', bpm: 126, score: 'G1! - G2 - | G1 G2 - F2 | E1! - E2 - | C2 C3 - D2' },
  { genre: 'House', style: 'Filter House', name: 'Mirrorball Lagoon', bpm: 121, score: 'E1! E2 - E1 | E2 - G#1 G#2 | A1! A2 - B1 | B2 -' },

  // Eurodance / Classic Eurodance: free downbeat for the kick, octave bounce after it.
  { genre: 'Eurodance', style: 'Classic Eurodance', name: 'Night Shuttle', bpm: 136, score: '- - F2! F2 | - C3 F2! - | - - D#2! G#2 | - C3!> A#2 G2' },
  { genre: 'Eurodance', style: 'Classic Eurodance', name: 'Metro Bounce', bpm: 132, score: '- A1 A2! - | - A1 A2! C3 | - G1 G2! - | - E2> G2 A2!' },
  { genre: 'Eurodance', style: 'Classic Eurodance', name: 'Starlit Arcade', bpm: 136, score: '- A1 A2 - | - A1 A2 A1 | - F1 F2 - | - G1 G2 G1' },
  { genre: 'Eurodance', style: 'Classic Eurodance', name: 'Sapphire Boulevard', bpm: 138, score: '- D2 D3 D2 | - D2 D3 - | - A#1 A#2 A#1 | - C2 C3 -' },
  { genre: 'Eurodance', style: 'Classic Eurodance', name: 'Ferris Heartbeat', bpm: 134, score: '- E1 E2 | - E1 E2 | - C1 C2 | - D1 D2', triplet: true },
  { genre: 'Eurodance', style: 'Classic Eurodance', name: 'Prism Romance', bpm: 140, score: '- G1 G2! G1 | - G1 G2! A#1 | - D#1 D#2! D#1 | - F1 F2! D2' },
  { genre: 'Eurodance', style: 'Classic Eurodance', name: 'Electric Postcard', bpm: 132, score: '- B1 B2 B1 | - B1 B2 - | - G1 G2 G1 | - A1 A2 F#2' },
  { genre: 'Eurodance', style: 'Classic Eurodance', name: 'Gemini Pulse', bpm: 142, score: '- C2 C3 C2 | - C2 C3 - | - G#1 G#2 A#2' },

  // Eurodance / Hands Up: bright off-beat drive under a chorus hook.
  { genre: 'Eurodance', style: 'Hands Up', name: 'Neon Chorus', bpm: 142, score: 'E2! - B2 E3 | - G3! E3 B2 | D2! - A2 D3 | - F#3!> E3 B2' },
  { genre: 'Eurodance', style: 'Hands Up', name: 'Pulse Parade', bpm: 148, score: 'G2! - G2 D3 | - A#2! G2 F2 | D#2! - G2 A#2 | F2 C3!> A#2 F2' },
  { genre: 'Eurodance', style: 'Hands Up', name: 'Confetti Rocket', bpm: 145, score: '- G1 G2 G1 | - G1 G2 B1 | - E1 E2 E1 | - D1 D2 F#1' },
  { genre: 'Eurodance', style: 'Hands Up', name: 'Skyward Fanfare', bpm: 148, score: '- A2! - A2 | - A2! - C3 | - F2! - F2 | - G2! - E2' },
  { genre: 'Eurodance', style: 'Hands Up', name: 'Laserlight Promise', bpm: 144, score: '- F2 F3 | - F2 C3 | - C#2 C#3 | - D#2 D#3', triplet: true },
  { genre: 'Eurodance', style: 'Hands Up', name: 'Glowstick Harbor', bpm: 146, score: '- D2 D3! D2 | - D2 D3! A2 | - B1 B2! B1 | - A1 A2! C#2' },
  { genre: 'Eurodance', style: 'Hands Up', name: 'Rainbow Velocity', bpm: 150, score: '- E2 E2 E3! | - E2 E2 E3! | - C2 C2 C3! | - D2 D2 B2!' },

  // Eurodance / Italo Disco: steady octave pulses that walk the chord roots.
  { genre: 'Eurodance', style: 'Italo Disco', name: 'Silver Lining', bpm: 128, score: 'D2! ~ F#2 A2 | - D3! ~ A2 | G2! - B2 D3 | A2! ~ E2> F#2' },
  { genre: 'Eurodance', style: 'Italo Disco', name: 'Moonbeam Cabriolet', bpm: 120, score: 'A1 A2 A1 A2 | A1 A2 A1 A2 | F1 F2 F1 F2 | G1 G2 G1 G2!' },
  { genre: 'Eurodance', style: 'Italo Disco', name: 'Neon Gondola', bpm: 118, score: 'D2! D3 D2 D3 | D2 D3 D2 D3 | A#1! A#2 A#1 A#2 | C2 C3 C2 C3' },
  { genre: 'Eurodance', style: 'Italo Disco', name: 'Cassette Sunset', bpm: 124, score: 'E2! - E3 E2 | - E3 E2 E3 | C2! - C3 C2 | - D3 D2 B1' },
  { genre: 'Eurodance', style: 'Italo Disco', name: 'Lido Snapshot', bpm: 122, score: 'G1! G2 G1 | G2 G1 G2 | D#1! D#2 D#1 | F1 F2 D2', triplet: true },
  { genre: 'Eurodance', style: 'Italo Disco', name: 'Satin Spaceship', bpm: 126, score: 'F#1! F#2 F#1 F#2 | E1 E2 C#2> D2' },

  // Eurodance / Eurotrance: trance rolls with pop chord movement.
  { genre: 'Eurodance', style: 'Eurotrance', name: 'Lift Ticket', bpm: 139, score: '- B1 B2! | - F#2 D3 | - A1 A2! | C#3> B2 F#2', triplet: true },
  { genre: 'Eurodance', style: 'Eurotrance', name: 'Polar Beacon', bpm: 138, score: '- A1 A2 A2 | - A1 A2 C3 | - F1 F2 F2 | - G1 G2 E2' },
  { genre: 'Eurodance', style: 'Eurotrance', name: 'Velocity Garden', bpm: 140, score: '- E2 - E3 | - E2 - B2 | - C2 - C3 | - D2 F#2> G2' },
  { genre: 'Eurodance', style: 'Eurotrance', name: 'Hologram Sunrise', bpm: 137, score: '- D2 D2 - | D3! - D2 D2 | - A#1 A#1 - | C3! - C2 C2' },
  { genre: 'Eurodance', style: 'Eurotrance', name: 'Ozone Dancer', bpm: 141, score: '- G2 G3 | - G2 D3 | - D#2 D#3 | - F2 A#2', triplet: true },
  { genre: 'Eurodance', style: 'Eurotrance', name: 'Satellite Lullaby', bpm: 139, score: '- B1 B2 B1 | B2! - B1 B2 | - G1 G2 G1 | A2! - A1 F#2' },

  // Electro: syncopated, staccato machine funk.
  { genre: 'Electro', style: 'Electro', name: 'Android Cipher', bpm: 128, score: 'C2! - - C2 | - D#2 - - | C2! - G1 - | - A#1 C2 -' },
  { genre: 'Electro', style: 'Electro', name: 'Vector Strut', bpm: 130, score: 'E1! - E2 - | - E1 - G1 | - - E1! - | D2 - E2 -' },
  { genre: 'Electro', style: 'Electro', name: 'Pixel Breakdance', bpm: 126, score: 'A1! - - A2 | - - A1 - | C2! - - A1 | - G1 - A2' },
  { genre: 'Electro', style: 'Electro', name: 'Laser Telegraph', bpm: 132, score: 'D2! - D2 | - F2 - | D2! - A1 | C2 - D2', triplet: true },
  { genre: 'Electro', style: 'Electro', name: 'Mainframe Bounce', bpm: 129, score: 'G1! - G1 - | - A#1 - G1 | - - G2! - | F1 - G1 D2' },
  { genre: 'Electro', style: 'Electro', name: 'Ionic Patrol', bpm: 134, score: 'B1! - - B1 | - D2 - B1 | E2! - B1 -' },

  // Breaks / Big Beat: bluesy, fat riffs with slides into the blue note.
  { genre: 'Breaks', style: 'Big Beat', name: 'Rocket Sneakers', bpm: 130, score: 'E1! - E1 G1> | A1 - E1! - | E2> D2 B1 - | G1! - A1> A#1' },
  { genre: 'Breaks', style: 'Big Beat', name: 'Junkyard Swagger', bpm: 128, score: 'A1! A1 - C2> | D2 - A1! - | A2!> G2 E2 - | D#2 - E2 C2' },
  { genre: 'Breaks', style: 'Big Beat', name: 'Boombox Rodeo', bpm: 132, score: 'D2! - D2 - | F2> G2 - D2 | - C3! - A2 | G2> F2 D2 -' },
  { genre: 'Breaks', style: 'Big Beat', name: 'Fuzzbox Jamboree', bpm: 135, score: 'G1! - A#1 | C2> C#2 D2! | G1 - F2 | D2> C2 A#1', triplet: true },
  { genre: 'Breaks', style: 'Big Beat', name: 'Sunburnt Hustle', bpm: 126, score: 'C2! - C2 D#2> | F2 - C2! - | A#1> C2 G1 -' },

  // Hardcore / Gabber: every step a hammer, accents everywhere.
  { genre: 'Hardcore', style: 'Gabber', name: 'Fury Machine', bpm: 190, score: 'A1! A1 A1! A1 | A1! A2 A1! A1 | A1! A1 A1! A1 | A#1! A1 E2! A1' },
  { genre: 'Hardcore', style: 'Gabber', name: 'Bulldozer Chorus', bpm: 180, score: 'D1! D1 D2! D1 | D1! D1 D2! D1 | D#1! D1 D2! D1 | D1! A1 D2! D1' },
  { genre: 'Hardcore', style: 'Gabber', name: 'Steel Tsunami', bpm: 195, score: 'E1! E2! E1! E2! | E1! E2! F1! E2! | E1! E2! E1! E2! | G1! F1! E1! E1!' },
  { genre: 'Hardcore', style: 'Gabber', name: 'Hailstorm Waltz', bpm: 175, score: 'C#1! C#1 C#2! | C#1! C#1 C#2! | C#1! D1 C#2! | G#1! C#1 C#2!', triplet: true },
  { genre: 'Hardcore', style: 'Gabber', name: 'Jackhammer Saint', bpm: 200, score: 'F1! F1! F2! F1 | F1! F#1! F2! F1 | F1! C2! F2! F1' },

  // Hardcore / Happy Hardcore: major-key bounce between root and octave.
  { genre: 'Hardcore', style: 'Happy Hardcore', name: 'Bubblegum Orbit', bpm: 170, score: '- C2 C3 - | - C2 C3 - | - A1 A2 - | - G1 G2 -' },
  { genre: 'Hardcore', style: 'Happy Hardcore', name: 'Candyfloss Sprint', bpm: 175, score: '- D2 D3 D2 | - D2 D3 F#2 | - G1 G2 G1 | - A1 A2 C#2' },
  { genre: 'Hardcore', style: 'Happy Hardcore', name: 'Sherbet Skies', bpm: 168, score: 'F2! A2 C3 | - F2 F3 | A#1! D2 F2 | - C2 C3', triplet: true },
  { genre: 'Hardcore', style: 'Happy Hardcore', name: 'Pogo Fireworks', bpm: 178, score: '- E2 E3! E2 | - E2 E3! G#2 | - A1 A2! A1 | - B1 B2! D#2' },
  { genre: 'Hardcore', style: 'Happy Hardcore', name: 'Lollipop Meteor', bpm: 172, score: '- G1 G2 G1 | - E1 E2 E1 | - C2 C3 D2' },
];
