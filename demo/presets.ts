/** Factory programs read from the loaded flash image, their amp envelopes, and the MIDI that edits them. */
export type Model = 'jp8000' | 'virus-b';
export type Stage = 'attack' | 'decay' | 'sustain' | 'release';
/** Raw parameter values, 0 to 127. */
export type AmpEnvelope = Record<Stage, number>;
/** mono: the JP-8000 patch's mono switch (address 0x47); undefined for the Virus B, whose key mode is not read. */
export type Program = { name: string; amp: AmpEnvelope; mono?: boolean };

// VERIFIED: gearmulator's jeLib/rom.cpp finds the JP-8000 patch table by its first name and reads 128 patches of
// 0xa0 bytes. Bytes 0x00-0x0f are the name; until the first 14-bit parameter (0x4a) a byte's offset is its SysEx
// parameter address (jemiditypes.h Patch: amp envelope 0x36-0x39).
const jpFirst = "Spit'n Slide Bs ";
const jpSize = 0xa0;
// VERIFIED: virusLib/romfile.cpp reads bank A singles at 0x50000, 256 bytes each, the name in bytes 240-249;
// microcontroller.cpp sends page A parameter n as CC n (amp envelope CC 59-61 and 63).
const virusBankA = 0x50000;
const virusSize = 0x100;
const jpAmp = { attack: 0x36, decay: 0x37, sustain: 0x38, release: 0x39 } as const;
const virusAmp = { attack: 59, decay: 60, sustain: 61, release: 63 } as const;

const text = (bytes: Uint8Array) =>
  String.fromCharCode(...bytes.map((b) => (b >= 0x20 && b < 0x7f ? b : 0x20)))
    .replace(/\s+/g, ' ')
    .trim();

function find(flash: Uint8Array, key: string) {
  const first = key.charCodeAt(0);
  outer: for (let i = flash.indexOf(first); i >= 0; i = flash.indexOf(first, i + 1)) {
    for (let j = 1; j < key.length; j++) if (flash[i + j] !== key.charCodeAt(j)) continue outer;
    return i;
  }
  return -1;
}

/**
 * The 128 programs a program change 0-127 selects after power-on. VERIFIED (offline renders of program changes
 * 0, 3, 51, 72 and 82 on the JP-8000 and 0, 1 and 126 on the Virus B): attack, release and octave follow these
 * tables. An image without the table gives [].
 */
export function readPrograms(model: Model, flash: Uint8Array): Program[] {
  const jp = model === 'jp8000';
  const start = jp ? find(flash, jpFirst) : virusBankA;
  const size = jp ? jpSize : virusSize;
  if (start < 0 || start + 128 * size > flash.length) return [];
  const map = jp ? jpAmp : virusAmp;
  return Array.from({ length: 128 }, (_, n) => {
    const p = flash.subarray(start + n * size, start + (n + 1) * size);
    return {
      name: text(jp ? p.subarray(0, 16) : p.subarray(240, 250)),
      amp: {
        attack: p[map.attack]! & 0x7f,
        decay: p[map.decay]! & 0x7f,
        sustain: p[map.sustain]! & 0x7f,
        release: p[map.release]! & 0x7f,
      },
      ...(jp ? { mono: p[0x47] === 1 } : {}),
    };
  });
}

/** MIDI channel 1 message that sets one amp envelope parameter of the program being played. */
export function ampEdit(model: Model, stage: Stage, value: number): Uint8Array {
  const v = Math.max(0, Math.min(127, Math.round(value)));
  if (model === 'virus-b') return Uint8Array.of(0xb0, virusAmp[stage], v);
  // VERIFIED: Roland DT1 to the temporary performance's upper patch (01 00 40 xx) changes the sound that program
  // changes on channel 1 select (offline renders of attack, decay and release).
  const body = [0x01, 0x00, 0x40, jpAmp[stage], v];
  const sum = (128 - (body.reduce((a, b) => a + b, 0) & 0x7f)) & 0x7f;
  return Uint8Array.of(0xf0, 0x41, 0x10, 0x00, 0x06, 0x12, ...body, sum, 0xf7);
}

/**
 * Stage time in ms per parameter value. VERIFIED by offline renders (5 ms windows, each divided by an attack 0,
 * sustain 127 reference of the same program): attack to 90 %, decay (sustain 0) and release to 1 % (-40 dB).
 * The renders stopped after 21 s: the last decay and release anchors extend the measured growth.
 */
const anchors = [0, 16, 32, 48, 64, 72, 80, 88, 96, 104, 112, 120, 127];
const times: Record<Model, Record<Exclude<Stage, 'sustain'>, number[]>> = {
  jp8000: {
    attack: [1, 2, 4, 110, 325, 470, 685, 925, 1375, 2110, 3220, 10795, 18625],
    decay: [95, 100, 320, 715, 1515, 2045, 2955, 3850, 5875, 8925, 13130, 19300, 27000],
    release: [140, 150, 300, 735, 1515, 2040, 2965, 3885, 5850, 9030, 13070, 19300, 27000],
  },
  'virus-b': {
    attack: [1, 5, 10, 25, 80, 160, 320, 630, 1260, 2520, 5035, 10065, 18500],
    decay: [15, 110, 360, 810, 1615, 2280, 3220, 4555, 6435, 9745, 14770, 22400, 31000],
    release: [15, 110, 360, 810, 1615, 2285, 3225, 4560, 6445, 9760, 14790, 22400, 31000],
  },
};

/** Seconds of a stage for a parameter value, interpolated between the measured anchors on a log scale. */
export function seconds(model: Model, stage: Exclude<Stage, 'sustain'>, value: number): number {
  const t = times[model][stage];
  const v = Math.max(0, Math.min(127, value));
  let i = 0;
  while (i < anchors.length - 2 && v > anchors[i + 1]!) i++;
  const f = (v - anchors[i]!) / (anchors[i + 1]! - anchors[i]!);
  return Math.exp(Math.log(t[i]!) + f * (Math.log(t[i + 1]!) - Math.log(t[i]!))) / 1000;
}

/** The parameter value whose stage time is closest to the given seconds (the inverse of seconds()). */
export function parameter(model: Model, stage: Exclude<Stage, 'sustain'>, time: number): number {
  let best = 0;
  for (let v = 1; v <= 127; v++)
    if (Math.abs(Math.log(seconds(model, stage, v)) - Math.log(Math.max(time, 1e-3))) <
      Math.abs(Math.log(seconds(model, stage, best)) - Math.log(Math.max(time, 1e-3))))
      best = v;
  return best;
}

/** The envelope view's parameters: measured times; the sustain level is the parameter's share of 127. */
export function adsr(model: Model, amp: AmpEnvelope) {
  return {
    attack: seconds(model, 'attack', amp.attack),
    decay: seconds(model, 'decay', amp.decay),
    sustain: amp.sustain / 127,
    release: seconds(model, 'release', amp.release),
    decayCurve: 0.7,
    releaseCurve: 0.7,
  };
}

/** Layer levels in dB (at most 0) that give a phrase's split bass and lead parts the same RMS. */
export function splitLevels({ bassDb, leadDb }: { bassDb: number; leadDb: number }): [number, number] {
  const gap = bassDb - leadDb;
  return [Math.min(0, Math.round(-gap)), Math.min(0, Math.round(gap))];
}
