/** Streaming causal windowed-sinc SRC. Each input frame is pulled at most once and never across the caller's event boundary. */
const TAPS = 96;
const PHASES = 512;
const delay = (TAPS - 1) / 2;
const tableCache = new Map<string, Float32Array>();
function coefficients(inputRate: number, outputRate: number): Float32Array {
  const key = `${inputRate}/${outputRate}`;
  const saved = tableCache.get(key);
  if (saved) return saved;
  const table = new Float32Array(TAPS * PHASES);
  const cutoff = 0.94 * Math.min(1, outputRate / inputRate);
  for (let p = 0; p < PHASES; p++) {
    let sum = 0;
    for (let k = 0; k < TAPS; k++) {
      const x = k - delay + p / PHASES;
      const window = 0.42 - 0.5 * Math.cos(2 * Math.PI * k / (TAPS - 1)) + 0.08 * Math.cos(4 * Math.PI * k / (TAPS - 1));
      const weight = window * (x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x));
      table[p * TAPS + k] = weight;
      sum += weight;
    }
    for (let k = 0; k < TAPS; k++) table[p * TAPS + k] /= sum;
  }
  if (tableCache.size >= 8) tableCache.delete(tableCache.keys().next().value!);
  tableCache.set(key, table);
  return table;
}
export type Pull = (count: number) => Float32Array;
export class RateConverter {
  private phase = 0;
  private cursor = 0;
  private readonly table: Float32Array;
  // Double mapping keeps the convolution inner loop contiguous at the ring boundary.
  private readonly l = new Float32Array(TAPS * 2);
  private readonly r = new Float32Array(TAPS * 2);
  readonly groupDelaySeconds: number;
  constructor(readonly inputRate: number, readonly outputRate: number) {
    if (![inputRate, outputRate].every(x => Number.isSafeInteger(x) && x >= 8000 && x <= 192000)) throw new RangeError('Unsupported PCM rate');
    this.table = inputRate === outputRate ? new Float32Array(0) : coefficients(inputRate, outputRate);
    this.groupDelaySeconds = inputRate === outputRate ? 0 : delay / inputRate;
  }
  render(left: Float32Array, right: Float32Array, offset: number, count: number, pull: Pull): void {
    while (count > 0) {
      // Each device call fits the 2048-frame preallocated native buffer, including at 24:1 downsampling.
      const n = Math.min(count, 512, Math.max(1, Math.floor(2048 * this.outputRate / this.inputRate)));
      if (this.inputRate === this.outputRate) {
        const pcm=pull(n);
        for (let i=0;i<n;i++) { left[offset+i]=pcm[2*i]; right[offset+i]=pcm[2*i+1]; }
      } else {
        const needed = Math.floor((this.phase + n * this.inputRate) / this.outputRate);
        const pcm = needed ? pull(needed) : null;
        const table = this.table, hl = this.l, hr = this.r, inputRate = this.inputRate, outputRate = this.outputRate;
        let at = 0, phase = this.phase, cursor = this.cursor;
        for (let i = 0; i < n; i++) {
          phase += inputRate;
          while (phase >= outputRate) {
            phase -= outputRate;
            if (--cursor < 0) cursor = TAPS - 1;
            hl[cursor] = hl[cursor + TAPS] = pcm![at++]!;
            hr[cursor] = hr[cursor + TAPS] = pcm![at++]!;
          }
          const base = TAPS * Math.floor(phase * PHASES / outputRate);
          // Unrolled 16 times. Each channel keeps one accumulator in ascending tap order, so the rounding
          // sequence equals the plain loop; only loop control and repeated weight loads go away.
          let l = 0, r = 0;
          for (let k = 0; k < TAPS; k += 16) {
            const t = base + k, h = cursor + k;
            let w = table[t]!; l += w * hl[h]!; r += w * hr[h]!;
            w = table[t+1]!; l += w * hl[h+1]!; r += w * hr[h+1]!;
            w = table[t+2]!; l += w * hl[h+2]!; r += w * hr[h+2]!;
            w = table[t+3]!; l += w * hl[h+3]!; r += w * hr[h+3]!;
            w = table[t+4]!; l += w * hl[h+4]!; r += w * hr[h+4]!;
            w = table[t+5]!; l += w * hl[h+5]!; r += w * hr[h+5]!;
            w = table[t+6]!; l += w * hl[h+6]!; r += w * hr[h+6]!;
            w = table[t+7]!; l += w * hl[h+7]!; r += w * hr[h+7]!;
            w = table[t+8]!; l += w * hl[h+8]!; r += w * hr[h+8]!;
            w = table[t+9]!; l += w * hl[h+9]!; r += w * hr[h+9]!;
            w = table[t+10]!; l += w * hl[h+10]!; r += w * hr[h+10]!;
            w = table[t+11]!; l += w * hl[h+11]!; r += w * hr[h+11]!;
            w = table[t+12]!; l += w * hl[h+12]!; r += w * hr[h+12]!;
            w = table[t+13]!; l += w * hl[h+13]!; r += w * hr[h+13]!;
            w = table[t+14]!; l += w * hl[h+14]!; r += w * hr[h+14]!;
            w = table[t+15]!; l += w * hl[h+15]!; r += w * hr[h+15]!;
          }
          left[offset+i] = l; right[offset+i] = r;
        }
        this.phase = phase; this.cursor = cursor;
      }
      offset += n; count -= n;
    }
  }
}
