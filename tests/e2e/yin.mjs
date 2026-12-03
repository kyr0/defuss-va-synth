/**
 * YIN fundamental-frequency estimate (de Cheveigné & Kawahara 2002): difference function, cumulative mean
 * normalized difference, absolute threshold, parabolic interpolation. Returns f0 in Hz and the aperiodicity
 * (normalized difference at the chosen lag; 0 for a perfectly periodic signal).
 */
export function yin(x, rate, fmin = 40, fmax = 2000, threshold = 0.1) {
  const maxTau = Math.ceil(rate / fmin), minTau = Math.max(2, Math.floor(rate / fmax)), width = x.length - maxTau;
  if (width < maxTau) throw new RangeError('YIN needs at least two periods of the lowest frequency');
  const cmnd = new Float64Array(maxTau + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    let d = 0;
    for (let i = 0; i < width; i++) { const v = x[i] - x[i + tau]; d += v * v; }
    running += d;
    cmnd[tau] = running ? d * tau / running : 1;
  }
  let tau = -1;
  for (let t = minTau; t < maxTau; t++) {
    if (cmnd[t] < threshold) { while (t + 1 < maxTau && cmnd[t + 1] < cmnd[t]) t++; tau = t; break; }
  }
  if (tau < 0) { tau = minTau; for (let t = minTau; t < maxTau; t++) if (cmnd[t] < cmnd[tau]) tau = t; }
  const a = cmnd[tau - 1], b = cmnd[tau], c = cmnd[tau + 1], curve = a - 2 * b + c;
  return { f0: rate / (tau + (curve ? (a - c) / (2 * curve) : 0)), aperiodicity: b };
}

/** Equal-tempered frequency of a MIDI note (A4 = 69 = 440 Hz). */
export const noteHz = note => 440 * 2 ** ((note - 69) / 12);
export const cents = (f, ref) => 1200 * Math.log2(f / ref);
export const dbfs = v => 20 * Math.log10(v);
