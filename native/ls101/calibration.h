/* Coefficients fitted to isolated ro-mono-101 0.1.7 panel sweeps, with
 * unit-endpoint tapers. All times are seconds. A panel position is normalized
 * to [0,1]. */
static struct {
  double cutoffBase, resonance, envOctaves, filterMod, vcoMod, volume, bend;
  double noiseState, noisePole, noiseGain, sustain;
} analog;
static double taper5(double x) { return (pow2(5 * x) - 1) / 31; }
static double lfoRate(double x) {
  /* Piecewise geometric interpolation in Hz between calibration points. */
  const double knots[] = {0, 24, 56, 88, 120, 127};
  const double rates[] = {.1, 1.141, 3.989, 10.078, 26.817, 36.688};
  const double octaves[] = {3.51224, 1.80576, 1.33712, 1.4119, .4522};
  double position = x * 127;
  int i = 0;
  while (i < 4 && position > knots[i + 1])
    ++i;
  return rates[i] *
         pow2(octaves[i] * (position - knots[i]) / (knots[i + 1] - knots[i]));
}
static void calibrate(double sr) {
  double x = unit(P_cutoff), x2 = x * x, x4 = x2 * x2;
  analog.cutoffBase = 5 * pow2(10.7 * x + .82 * x4 * x4);
  analog.resonance = 4.96 * unit(P_resonance);
  x = unit(P_vcfEnv);
  analog.envOctaves = 6.5 * x - 4 * x * x + 4.75 * x * x * x;
  analog.filterMod = 3.65 * (pow2(4.2 * unit(P_vcfMod)) - 1) / (pow2(4.2) - 1);
  analog.vcoMod = 20.7 * (pow2(4.7 * unit(P_vcoMod)) - 1) / (pow2(4.7) - 1);
  x = unit(P_bendVco);
  analog.bend = 17.9435 * x - 15.1466 * x * x + 14.9549 * x * x * x;
  x = unit(P_volume);
  analog.volume = (pow2(4.5 * x) - 1) / 21.627417;
  x = unit(P_sustain);
  analog.sustain = clip(x - .063 * (1 - x) * (1 - x), 0, 1);
  analog.noisePole = 1 - pow2(-9.06472 * 175 / sr);
  analog.noiseGain =
      1.05 * __builtin_sqrt((2 - analog.noisePole) / analog.noisePole);
  s.aCoef =
      1 - pow2(-1.44269504 / (sr * (.0008 + 1.58 * taper5(unit(P_attack)))));
  s.dCoef = 1 - pow2(-1.44269504 /
                     (sr * (.0010 + 3.95 * taper5(unit(P_decay)) *
                                        (1 + .27 * taper5(unit(P_decay))))));
  s.rCoef = 1 - pow2(-1.44269504 /
                     (sr * (.0013 + 3.94 * taper5(unit(P_release)) *
                                        (1 + .27 * taper5(unit(P_release))))));
  s.glideCoef =
      1 - pow2(-1.44269504 / (sr * (.0014 + .79 * taper5(unit(P_portaTime)))));
  s.lfoInc = lfoRate(unit(P_lfoRate)) / sr;
}
