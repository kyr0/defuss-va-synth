/* Coefficients fitted to isolated ro-mono-101 0.1.7 panel sweeps, with
 * unit-endpoint tapers. All times are seconds. A panel position is normalized
 * to [0,1]. Why fitted laws rather than a circuit simulation: each control is
 * matched against the reference where it is measured, at a tenth of the cost.
 * VERIFIED: with these laws the voice meets 281 of 285 audio cases against the
 * reference running the original ROM (evidence/ls101-lemus-audio.json). */
static struct {
  double cutoffBase, resonance, envOctaves, filterMod, vcoMod, volume, bend, trackSlope, trackAt60;
  double noiseState, noiseState2, noisePole, noisePole2, noiseGain, noiseLevel, sustain, pulsePole, resonanceGain;
} analog;
/* 1 - e^-y for a one-pole coefficient. pow2 is accurate to about 1e-6, which is all of 1 - e^-y for a time constant of
   seconds at 96 kHz, so small arguments use the series (relative error below 1e-12); from y = 1e-3 up, the pow2 form's
   relative error is below 0.1 %. */
static double pole(double y) { return y < 1e-3 ? y * (1 - y * (.5 - y / 6)) : 1 - pow2(-1.44269504 * y); }
static double taper5(double x) { return (pow2(5 * x) - 1) / 31; }
/* The panel laws as functions of the normalized position x, shared by calibrate() and ls_readout() (voice.c), so the
   site's readouts are the engine's own values. */
/* log2 Hz of the self-oscillating filter over the cutoff travel, fitted to all 128 positions from 19 up (1.0 cent RMS,
   worst 5.6 cents at 127). The filter self-oscillates at its nominal frequency, so this is the cutoff law. */
static double cutoffHz(double x) {
  return pow2(
      2.083248 +
      x * (12.727461 +
           x * (-4.535803 + x * (2.373965 + x * (1.262058 - .062549 * x)))));
}
/* Semitones at full bender deflection: a quintic through zero, fitted at 17 positions (within 0.6 cent). */
static double bendSemitones(double x) {
  return x * (17.80394 + x * (-17.75987 + x * (31.20321 + x * (-26.69788 + 13.20797 * x))));
}
/* Envelope time constants in seconds: an offset plus the five-octave taper, fitted at 17 positions each with the 1.71
   attack target and the VCA threshold (voice.c): attack within 0.7 %, decay 0.6 %, release 2.1 % of the reference.
   Portamento: the same taper (within 1 % above position 24, 0.6 ms below). */
static double attackSeconds(double x) { return .00103 + 3.78601 * taper5(x); }
static double decaySeconds(double x) { return .00205 + 4.36498 * taper5(x); }
static double releaseSeconds(double x) { return .00181 + 4.35991 * taper5(x); }
static double glideSeconds(double x) { return .00321 + .78418 * taper5(x); }
static double lfoRate(double x) {
  /* The reference's rate every 4 positions (and at 127), geometric between them. */
  static const double rates[33] = {0.085449, 0.21538, 0.3649, 0.53054, 0.71402, 0.91682, 1.141, 1.3887, 1.662, 1.9633, 2.2952, 2.6605, 3.0624, 3.5041, 3.9892, 4.5219, 5.1067, 5.7487, 6.454, 7.2298, 8.0848, 9.0296, 10.078, 11.248, 12.564, 14.057, 15.774, 17.78, 20.172, 23.103, 26.817, 31.741, 36.688};
  static const double octaves[32] = {1.33376, 0.76060, 0.53997, 0.42849, 0.36067, 0.31560, 0.28338, 0.25919, 0.24037, 0.22534, 0.21311, 0.20296, 0.19436, 0.18709, 0.18082, 0.17545, 0.17085, 0.16697, 0.16376, 0.16124, 0.15945, 0.15849, 0.15846, 0.15956, 0.16203, 0.16625, 0.17270, 0.18215, 0.19569, 0.21508, 0.24321, 0.20896};
  double position = x * 127;
  int i = position >= 124 ? 31 : (int)(position / 4);
  double width = i == 31 ? 3 : 4;
  return rates[i] * pow2(octaves[i] * (position - 4 * i) / width);
}
static void calibrate(double sr) {
  double x;
  analog.cutoffBase = cutoffHz(unit(P_cutoff));
  analog.resonance = 4.96 * unit(P_resonance);
  /* The passband keeps more level at resonance than 1 / (1 + k): 6.5 dB per unit of travel, at the filter input
     (within 0.3 dB of the reference from resonance 0 to 96 with a saw playing). */
  analog.resonanceGain = pow2(1.08 * unit(P_resonance));
  /* Key follow: the filter moves u octaves per keyboard octave, plus an offset that peaks mid-travel, fitted over the
     depth and keys 48-84 (0.35 cent RMS, worst 0.85). Both are linear in the key: an octave slope and a value at key 60. */
  x = unit(P_keyFollow);
  analog.trackSlope = x - x * (1 - x) * .00422 - .001331 * x;
  analog.trackAt60 = 2 * x + x * (1 - x) * (.148297 - .026251 * x) + .007563 * x;
  x = unit(P_vcfEnv);
  analog.envOctaves = 6.5 * x - 4 * x * x + 4.75 * x * x * x;
  /* LFO to filter, octaves of peak deviation: the travel times an exponential of a quartic, fitted at 17 positions. */
  x = unit(P_vcfMod);
  analog.filterMod =
      x * pow2(-.83028 +
               x * (1.71163 + x * (3.76897 + x * (-6.70768 + 4.23599 * x))));
  analog.vcoMod = 20.7 * (pow2(4.7 * unit(P_vcoMod)) - 1) / (pow2(4.7) - 1);
  analog.bend = bendSemitones(unit(P_bendVco));
  x = unit(P_volume);
  /* Volume: a five-octave taper fitted at 16 positions (within 0.03 dB); the default position 95 keeps its level. */
  analog.volume = .034815 * (pow2(4.997892 * x) - 1);
  x = unit(P_sustain);
  /* Sustain as the VCA passes it, x - 0.0521 (1 - x)^1.75 (within 0.4 percentage points at 16 positions), stored as the
     envelope level above the VCA threshold. */
  double r = 1 - x, q = __builtin_sqrt(r);
  analog.sustain = x ? .055 + .945 * clip(x - .05211 * r * q * __builtin_sqrt(q), 0, 1) : 0;
  /* The noise source: white noise through one-pole lowpasses at 2760 and 1143 Hz, fitted to a 12 s take (within 0.43 dB
     in every third octave from 20 Hz to 14 kHz). The gain is the power normalization of a 175 Hz one-pole, which keeps
     the noise density independent of the sample rate, set 1.7 dB below the earlier calibration's level. */
  analog.noisePole = pole(6.28318531 * 2759.6 / sr);
  analog.noisePole2 = pole(6.28318531 * 1143.1 / sr);
  double dc = pole(6.28318531 * 175 / sr);
  analog.noiseGain = 1.05 * .822243 * __builtin_sqrt((2 - dc) / dc);
  /* The NOISE slider's level relative to the saw, in dB: a quadratic over the travel, fitted at 16 positions. */
  x = unit(P_noise);
  analog.noiseLevel = x * pow2(.1660964 * (-5.1338 + x * (-5.2869 + 5.6371 * x)));
  s.aCoef = pole(1 / (sr * attackSeconds(unit(P_attack))));
  s.dCoef = pole(1 / (sr * decaySeconds(unit(P_decay))));
  s.rCoef = pole(1 / (sr * releaseSeconds(unit(P_release))));
  s.glideCoef = pole(1 / (sr * glideSeconds(unit(P_portaTime))));
  s.lfoInc = lfoRate(unit(P_lfoRate)) / sr;
  /* The pulse's mean follows its width through a 2 Hz coupling (voice.c): LFO width modulation then swings the output
     as the reference's does (within 3 % at three depths). */
  analog.pulsePole = pole(6.28318531 * 2 / sr);
}
