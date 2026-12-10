import { LS101_INIT, type Ls101Patch } from '../../../src/ls101/protocol.ts';

/**
 * The factory patches the panel's PATCH selector offers, grouped by the music they suit: basses first, then sounds for
 * trance, techno, eurodance, industrial and 90s and 00s styles. The instrument had no patch memory; these are panel
 * settings, each written as its changes from the panel's initial position (LS101_INIT).
 * Why settings rather than recordings: a patch is the panel itself, so selecting one moves every control and the user
 * edits from there, as with a written-down patch sheet.
 * The values were chosen against the panel's measured responses that panel.tsx readout() prints: cutoff
 * 5·2^(10.7x+0.82x⁸) Hz (64 ≈ 230 Hz, 90 ≈ 1 kHz), envelope times (decay 30 ≈ 0.16 s, 60 ≈ 0.55 s, 90 ≈ 1.5 s), LFO
 * rate (24 = 1.1 Hz, 56 = 4 Hz, 88 = 10 Hz). Switches are zero-based positions: range 0-3 = 16′, 8′, 4′, 2′; LFO
 * wave triangle, square, random, noise; PWM envelope, manual, LFO; sub −1 oct square, −2 oct square, −2 oct pulse;
 * VCA envelope, gate; trigger gate + trig, gate, LFO; portamento auto, off, on.
 * VERIFIED: tests/ls101/site.test.ts plays a note on every patch in the engine: each sounds and stays below full scale.
 */
type Patch = { group: string; name: string; patch: Ls101Patch };
const group = (name: string, patches: [string, Partial<Ls101Patch>][]): Patch[] =>
  patches.map(([patchName, set]) => ({ group: name, name: patchName, patch: { ...LS101_INIT, ...set } }));

export const FACTORY: readonly Patch[] = [
  ...group('Bass', [
    ['Sub foundation', {}],
    ['Rubber bass', { range: 0, pulse: 0, saw: 112, sub: 92, cutoff: 46, resonance: 84, vcfEnv: 81, decay: 74, sustain: 27, release: 36 }],
    ['Deep sub', { pulse: 0, saw: 0, sub: 127, cutoff: 52, resonance: 8, vcfEnv: 18, keyFollow: 64, decay: 60, sustain: 110, release: 30 }],
    ['Punch bass', { range: 0, pulse: 0, saw: 110, sub: 90, cutoff: 50, resonance: 40, vcfEnv: 92, decay: 40, sustain: 30, release: 20 }],
    ['Pluck bass', { range: 0, pulse: 100, width: 20, saw: 0, sub: 60, cutoff: 44, resonance: 72, vcfEnv: 96, decay: 34, sustain: 0, release: 24 }],
    ['Square bass', { range: 0, pulse: 127, width: 0, saw: 0, sub: 64, cutoff: 62, resonance: 30, vcfEnv: 52, decay: 55, sustain: 70 }],
    ['Fat octave', { range: 0, pulse: 80, width: 10, saw: 110, sub: 127, subMode: 1, cutoff: 56, resonance: 35, vcfEnv: 70 }],
    ['Warm round', { range: 0, pulse: 40, saw: 60, sub: 110, cutoff: 54, resonance: 20, vcfEnv: 40, attack: 6, decay: 80, sustain: 90, release: 40 }],
    ['Thump', { range: 0, pulse: 0, saw: 60, sub: 100, cutoff: 40, resonance: 20, vcfEnv: 110, decay: 24, sustain: 0, release: 16 }],
    ['Glide bass', { range: 0, pulse: 0, saw: 120, sub: 80, cutoff: 56, resonance: 60, vcfEnv: 70, sustain: 80, porta: 2, portaTime: 55 }],
    ['Pulse-width bass', { range: 0, pulse: 127, saw: 0, pwm: 2, width: 60, lfoRate: 30, sub: 70, cutoff: 62, resonance: 40, vcfEnv: 60 }],
    ['Gated bass', { range: 0, pulse: 0, saw: 100, sub: 90, cutoff: 55, resonance: 50, vcfEnv: 75, decay: 45, sustain: 20, vcaMode: 1 }],
    ['Growl', { range: 0, pulse: 0, saw: 127, sub: 50, cutoff: 58, resonance: 95, vcfEnv: 60, vcfMod: 30, lfoRate: 40, decay: 70, sustain: 60 }],
    ['Wobble', { range: 0, pulse: 0, saw: 120, sub: 80, cutoff: 50, resonance: 70, vcfEnv: 10, vcfMod: 90, lfoRate: 40, sustain: 127 }],
  ]),
  ...group('Trance', [
    ['Offbeat bass', { range: 0, pulse: 0, saw: 120, sub: 50, cutoff: 58, resonance: 45, vcfEnv: 80, decay: 36, sustain: 10, release: 20 }],
    ['Trance pluck', { range: 2, pulse: 60, width: 30, saw: 127, sub: 0, cutoff: 62, resonance: 60, vcfEnv: 85, decay: 40, sustain: 0, release: 50 }],
    ['Arp sequence', { range: 2, pulse: 110, width: 50, saw: 0, sub: 0, cutoff: 70, resonance: 75, vcfEnv: 70, decay: 45, sustain: 0, release: 40 }],
    ['Gated lead', { range: 2, pulse: 0, saw: 127, sub: 0, cutoff: 95, resonance: 40, vcfEnv: 20, vcaMode: 1 }],
    ['Filter sine', { pulse: 0, saw: 0, sub: 0, noise: 0, resonance: 127, cutoff: 55, keyFollow: 127, vcfEnv: 0, vcaMode: 1 }],
    ['Rising sweep', { pulse: 0, saw: 127, sub: 30, cutoff: 50, resonance: 80, vcfEnv: 75, attack: 100, decay: 110, sustain: 80, release: 90 }],
  ]),
  ...group('Techno', [
    ['Acid squelch', { pulse: 0, saw: 127, sub: 0, cutoff: 45, resonance: 110, vcfEnv: 95, keyFollow: 30, decay: 40, sustain: 0, release: 20, porta: 0, portaTime: 40 }],
    ['Acid square', { pulse: 127, width: 0, saw: 0, sub: 0, cutoff: 42, resonance: 112, vcfEnv: 100, keyFollow: 30, decay: 50, sustain: 0, release: 20, porta: 0, portaTime: 40 }],
    ['Clockwork pluck', { sub: 30, cutoff: 48, resonance: 91, vcfEnv: 93, decay: 72, sustain: 0 }],
    ['Minimal blip', { range: 2, pulse: 127, width: 0, saw: 0, sub: 0, cutoff: 75, resonance: 70, vcfEnv: 60, decay: 20, sustain: 0, release: 10 }],
    ['Warehouse stab', { pulse: 70, saw: 110, sub: 0, cutoff: 60, resonance: 70, vcfEnv: 90, decay: 38, sustain: 0, release: 30 }],
    ['Rumble', { range: 0, pulse: 0, saw: 0, sub: 127, subMode: 1, noise: 20, cutoff: 40, resonance: 60, vcfEnv: 60, decay: 90, sustain: 50 }],
  ]),
  ...group('Eurodance', [
    ['Euro bass', { range: 0, pulse: 0, saw: 127, sub: 70, cutoff: 62, resonance: 40, vcfEnv: 70, decay: 40, sustain: 30, release: 20 }],
    ['Euro sub', { range: 0, pulse: 0, saw: 40, sub: 127, cutoff: 50, resonance: 10, vcfEnv: 30, decay: 70, sustain: 90 }],
    ['Euro pluck', { range: 2, pulse: 100, width: 40, saw: 90, sub: 0, cutoff: 75, resonance: 30, vcfEnv: 60, decay: 50, sustain: 30, release: 40 }],
    ['Square lead', { range: 2, pulse: 127, width: 10, saw: 0, sub: 0, cutoff: 100, resonance: 20, vcfEnv: 20, vcaMode: 1, vcoMod: 10, lfoRate: 60 }],
    ['Rave stab', { pulse: 80, saw: 127, sub: 0, cutoff: 64, resonance: 85, vcfEnv: 90, decay: 42, sustain: 0, release: 30 }],
  ]),
  ...group('Industrial', [
    ['Noise sweep', { pulse: 0, saw: 0, sub: 0, noise: 127, cutoff: 60, resonance: 90, vcfEnv: 72, attack: 87, release: 87 }],
    ['Metal grind', { pulse: 127, width: 100, saw: 127, sub: 0, noise: 40, cutoff: 70, resonance: 100, vcfMod: 60, lfoWave: 3, lfoRate: 100, vcoMod: 20 }],
    ['Random bursts', { pulse: 0, saw: 127, sub: 0, cutoff: 55, resonance: 90, vcfMod: 80, lfoWave: 2, lfoRate: 70, trigger: 2, decay: 30, sustain: 0 }],
    ['Hammer', { range: 0, pulse: 0, saw: 0, sub: 100, noise: 100, cutoff: 45, resonance: 50, vcfEnv: 110, decay: 26, sustain: 0, release: 20 }],
    ['Siren', { pulse: 127, saw: 0, sub: 0, vcoMod: 90, lfoWave: 0, lfoRate: 30, cutoff: 90, resonance: 40, vcaMode: 1 }],
    ['Machine drone', { range: 0, pulse: 100, pwm: 2, saw: 100, sub: 80, subMode: 2, cutoff: 50, resonance: 90, vcfMod: 50, lfoRate: 20, vcaMode: 1 }],
  ]),
  ...group('90s', [
    ['Hollow reed', { saw: 0, pulse: 127, sub: 0, pwm: 2, width: 95, lfoRate: 48, cutoff: 93, vcfEnv: 14, attack: 48, release: 67 }],
    ['Rave hoover', { pulse: 127, pwm: 2, width: 70, lfoRate: 70, saw: 127, sub: 0, cutoff: 72, resonance: 40, vcfEnv: 50, porta: 2, portaTime: 50 }],
    ['House bass', { range: 0, pulse: 100, width: 15, saw: 40, sub: 100, cutoff: 52, resonance: 55, vcfEnv: 75, decay: 45, sustain: 20 }],
    ['Breakbeat sub', { range: 0, pulse: 0, saw: 60, sub: 127, subMode: 1, cutoff: 48, resonance: 20, vcfEnv: 40, decay: 80, sustain: 40 }],
    ['Whistle', { pulse: 0, saw: 0, sub: 0, resonance: 127, cutoff: 80, keyFollow: 127, vcfEnv: 0, vcfMod: 10, lfoRate: 70, attack: 20, sustain: 127 }],
  ]),
  ...group('00s', [
    ['Electroclash bass', { range: 0, pulse: 100, width: 20, saw: 127, sub: 60, cutoff: 66, resonance: 60, vcfEnv: 70, decay: 45, sustain: 50 }],
    ['Click bass', { range: 0, pulse: 80, width: 0, saw: 0, sub: 110, cutoff: 50, resonance: 30, vcfEnv: 70, decay: 26, sustain: 0, release: 15 }],
    ['Squeal lead', { range: 2, pulse: 127, width: 90, saw: 0, sub: 0, cutoff: 85, resonance: 80, vcfMod: 50, lfoRate: 75 }],
    ['Electro saw', { range: 2, pulse: 0, saw: 127, sub: 0, cutoff: 95, resonance: 50, vcfEnv: 30, porta: 0, portaTime: 35, vcoMod: 6, lfoRate: 70 }],
    ['Wonky bass', { range: 0, pulse: 0, saw: 127, sub: 100, cutoff: 45, resonance: 75, vcfEnv: 10, vcfMod: 100, lfoRate: 50, decay: 100, sustain: 127 }],
  ]),
];
