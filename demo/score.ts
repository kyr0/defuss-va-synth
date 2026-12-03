export const phrase = [
  65, 0, 68, 72, 0, 68, 77, 0, 65, 0, 72, 68, 75, 0, 72, 0, 61, 0, 65, 68, 73,
  0, 68, 0, 63, 0, 67, 70, 75, 70, 67, 0,
] as const;

export const noteNames = [
  'C',
  'C♯',
  'D',
  'D♯',
  'E',
  'F',
  'F♯',
  'G',
  'G♯',
  'A',
  'A♯',
  'B',
] as const;
export const noteName = (n: number) =>
  noteNames[n % 12] + (Math.floor(n / 12) - 1);
export const noteKeys = new Map(
  Object.entries({
    KeyA: 0,
    KeyW: 1,
    KeyS: 2,
    KeyE: 3,
    KeyD: 4,
    KeyF: 5,
    KeyT: 6,
    KeyG: 7,
    KeyY: 8,
    KeyH: 9,
    KeyU: 10,
    KeyJ: 11,
    KeyK: 12,
    KeyO: 13,
    KeyL: 14,
  }),
);
export type PhraseEvent = { frame: number; bytes: Uint8Array };

export function score(
  sampleRate: number,
  bpm: number,
  velocity: number,
  firstFrame: number,
) {
  if (
    !Number.isInteger(sampleRate) ||
    sampleRate < 8000 ||
    !Number.isFinite(bpm) ||
    bpm < 60 ||
    bpm > 200 ||
    !Number.isInteger(velocity) ||
    velocity < 1 ||
    velocity > 127 ||
    !Number.isSafeInteger(firstFrame) ||
    firstFrame < 0
  )
    throw new RangeError('Invalid phrase settings');
  const step = (sampleRate * 60) / bpm / 4;
  const events: PhraseEvent[] = [];
  phrase.forEach((note, i) => {
    if (!note) return;
    const accent =
      i % 4 === 0 ? velocity : Math.max(1, Math.round(velocity * 0.84));
    events.push(
      {
        frame: firstFrame + Math.round(i * step),
        bytes: Uint8Array.of(0x90, note, accent),
      },
      {
        frame: firstFrame + Math.round((i + 0.76) * step),
        bytes: Uint8Array.of(0x80, note, 0),
      },
    );
  });
  return { events, step, frames: Math.round(phrase.length * step) };
}

/** Stereo RIFF/WAVE PCM16. Gain is the same linear output gain used in Web Audio. */
export function wav(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  gain: number,
): ArrayBuffer {
  if (
    left.length !== right.length ||
    !Number.isSafeInteger(sampleRate) ||
    sampleRate <= 0 ||
    !Number.isFinite(gain) ||
    gain < 0 ||
    left.length > (0xffffffff - 36) / 4
  )
    throw new RangeError('Invalid PCM');
  const bytes = new ArrayBuffer(44 + left.length * 4);
  const view = new DataView(bytes);
  const tag = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++)
      view.setUint8(offset + i, value.charCodeAt(i));
  };
  tag(0, 'RIFF');
  view.setUint32(4, bytes.byteLength - 8, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, bytes.byteLength - 44, true);
  function pcm(sample: number) {
    const scaled = Math.max(-1, Math.min(1, sample * gain));
    return Math.round(scaled * (scaled < 0 ? 32768 : 32767));
  }
  for (let i = 0; i < left.length; i++) {
    view.setInt16(44 + i * 4, pcm(left[i]!), true);
    view.setInt16(46 + i * 4, pcm(right[i]!), true);
  }
  return bytes;
}
