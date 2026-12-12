/**
 * The JL8000 sound parameters a host sets by name: every byte of a patch from LFO 1's waveform (0x10) to the
 * oscillator shift (0x49), and the performance's key mode. Names, ranges and value names come from Gearmulator's
 * je8086 parameter descriptions (jeJucePlugin/parameterDescriptions_je.json, GPL-3.0, in the pinned 2.2.2 archive
 * vendor/gearmulator-2.2.2-ucor-source.tar.xz); where one byte has several names there, the first is kept.
 * A value travels as the original vendor's DT1 to the byte (owner's manual p.117-123), written to the upper and the lower
 * patch as the panel writes both with both parts selected. Why DT1 rather than the panel's pots: a pot's A/D value
 * reaches the byte through the firmware's knob curve, so a pot set to the place of value 105 stored 112.
 * VERIFIED: the defaults are the bundled free image's power-on performance (PD Dual Saws, upper patch), read back by
 * RQ1 in tests/instrument.test.ts; the pot curve was measured offline (probe 2026-12-12).
 */
import { BLOCKS, dt1 } from './protocol.ts';

export interface Jl8000Param {
  readonly name: string;
  readonly label: string;
  /** Where the byte lives: a patch (written to both) or the performance's common block. */
  readonly block: 'patch' | 'common';
  readonly offset: number;
  readonly min: number;
  readonly max: number;
  readonly default: number;
  readonly values?: readonly string[];
}

export const JL8000_PARAMS: readonly Jl8000Param[] = [
  { name: 'lfo1Waveform', label: 'LFO1 Waveform', block: 'patch', offset: 16, min: 0, max: 3, default: 0, values: ['TRIANGLE', 'SAWTOOTH', 'SQUARE', 'RANDOM'] },
  { name: 'lfo1Rate', label: 'LFO1 RATE', block: 'patch', offset: 17, min: 0, max: 127, default: 64 },
  { name: 'lfo1Fade', label: 'LFO1 FADE', block: 'patch', offset: 18, min: 0, max: 127, default: 0 },
  { name: 'lfo2Rate', label: 'LFO2 RATE', block: 'patch', offset: 19, min: 0, max: 127, default: 84 },
  { name: 'lfo2DepthSelect', label: 'LFO2 DEPTH SELECT', block: 'patch', offset: 20, min: 0, max: 2, default: 0, values: ['PITCH', 'FILTER', 'AMP'] },
  { name: 'ringModulatorSwitch', label: 'RING MODULATOR', block: 'patch', offset: 21, min: 0, max: 1, default: 0, values: ['OFF', 'ON'] },
  { name: 'crossModulationDepth', label: 'CROSS MOD DEPTH', block: 'patch', offset: 22, min: 0, max: 127, default: 0 },
  { name: 'oscillatorBalance', label: 'OSC BALANCE', block: 'patch', offset: 23, min: 0, max: 127, default: 0 },
  { name: 'lfo1AndEnvelopeDestination', label: 'LFO1 & ENV DEST', block: 'patch', offset: 24, min: 0, max: 2, default: 0, values: ['OSC1+2', 'OSC2', 'X-MOD'] },
  { name: 'oscLfo1Depth', label: 'OSC LFO1 DEPTH', block: 'patch', offset: 25, min: 0, max: 127, default: 64 },
  { name: 'pitchLfo2Depth', label: 'PITCH LFO2 DEPTH', block: 'patch', offset: 26, min: 0, max: 127, default: 74 },
  { name: 'pitchEnvelopeDepth', label: 'PITCH ENV DEPTH', block: 'patch', offset: 27, min: 0, max: 127, default: 64 },
  { name: 'pitchEnvelopeAttackTime', label: 'PITCH ENV ATTACK', block: 'patch', offset: 28, min: 0, max: 127, default: 0 },
  { name: 'pitchEnvelopeDecayTime', label: 'PITCH ENV DECAY', block: 'patch', offset: 29, min: 0, max: 127, default: 40 },
  { name: 'osc1Waveform', label: 'OSC WAVEFORM', block: 'patch', offset: 30, min: 0, max: 6, default: 0, values: ['SUPER SAW', 'TRIANGLE MOD', 'NOISE', 'FEEDBACK OSC', 'SQR (PWM)', 'SAW', 'TRIANGLE'] },
  { name: 'osc1Control1', label: 'OSC1 CTRL 1', block: 'patch', offset: 31, min: 0, max: 127, default: 30 },
  { name: 'osc1Control2', label: 'OSC1 CTRL 2', block: 'patch', offset: 32, min: 0, max: 127, default: 60 },
  { name: 'osc2Waveform', label: 'OSC2 WAVEFORM', block: 'patch', offset: 33, min: 0, max: 3, default: 1, values: ['SQR (PWM)', 'SAW', 'TRIANGLE', 'NOISE'] },
  { name: 'osc2SyncSwitch', label: 'OSC2 SYNC', block: 'patch', offset: 34, min: 0, max: 1, default: 0, values: ['OFF', 'ON'] },
  { name: 'osc2Range', label: 'OSC2 RANGE', block: 'patch', offset: 35, min: 0, max: 50, default: 25 },
  { name: 'osc2FineWide', label: 'OSC2 FINE WIDE', block: 'patch', offset: 36, min: 0, max: 100, default: 50 },
  { name: 'osc2Control1', label: 'OSC2 CTRL1', block: 'patch', offset: 37, min: 0, max: 127, default: 0 },
  { name: 'osc2Control2', label: 'OSC2 CTRL2', block: 'patch', offset: 38, min: 0, max: 127, default: 0 },
  { name: 'filterType', label: 'FLT TYPE', block: 'patch', offset: 39, min: 0, max: 2, default: 2, values: ['HPF', 'BPF', 'LPF'] },
  { name: 'cutoffSlope', label: 'CUTOFF SLOPE', block: 'patch', offset: 40, min: 0, max: 1, default: 1, values: ['-12dB/oct', '-24dB/oct'] },
  { name: 'cutoffFrequency', label: 'FLT CUTOFF FREQ', block: 'patch', offset: 41, min: 0, max: 127, default: 92 },
  { name: 'resonance', label: 'FLT RESONANCE', block: 'patch', offset: 42, min: 0, max: 127, default: 8 },
  { name: 'cutoffFrequencyKeyFollow', label: 'FLT KEY FOLLOW', block: 'patch', offset: 43, min: 0, max: 127, default: 84 },
  { name: 'filterLfo1Depth', label: 'FLT LFO1 DEPTH', block: 'patch', offset: 44, min: 0, max: 127, default: 64 },
  { name: 'filterLfo2Depth', label: 'FLT LFO2 DEPTH', block: 'patch', offset: 45, min: 0, max: 127, default: 64 },
  { name: 'filterEnvelopeDepth', label: 'FLT ENV DEPTH', block: 'patch', offset: 46, min: 0, max: 127, default: 74 },
  { name: 'filterEnvelopeAttackTime', label: 'FLT ENV ATTACK', block: 'patch', offset: 47, min: 0, max: 127, default: 60 },
  { name: 'filterEnvelopeDecayTime', label: 'FLT ENV DECAY', block: 'patch', offset: 48, min: 0, max: 127, default: 90 },
  { name: 'filterEnvelopeSustainLevel', label: 'FLT ENV SUSTAIN', block: 'patch', offset: 49, min: 0, max: 127, default: 90 },
  { name: 'filterEnvelopeReleaseTime', label: 'FLT ENV RELEASE', block: 'patch', offset: 50, min: 0, max: 127, default: 70 },
  { name: 'ampLevel', label: 'AMP LEVEL', block: 'patch', offset: 51, min: 0, max: 127, default: 96 },
  { name: 'ampLfo1Depth', label: 'AMP LFO1 DEPTH', block: 'patch', offset: 52, min: 0, max: 127, default: 64 },
  { name: 'ampLfo2Depth', label: 'AMP LFO2 DEPTH', block: 'patch', offset: 53, min: 0, max: 127, default: 64 },
  { name: 'ampEnvelopeAttackTime', label: 'AMP ENV ATTACK', block: 'patch', offset: 54, min: 0, max: 127, default: 56 },
  { name: 'ampEnvelopeDecayTime', label: 'AMP ENV DECAY', block: 'patch', offset: 55, min: 0, max: 127, default: 80 },
  { name: 'ampEnvelopeSustainLevel', label: 'AMP ENV SUSTAIN', block: 'patch', offset: 56, min: 0, max: 127, default: 110 },
  { name: 'ampEnvelopeReleaseTime', label: 'AMP ENV RELEASE', block: 'patch', offset: 57, min: 0, max: 127, default: 70 },
  { name: 'autoPanManualPanSwitch', label: 'LFO1 MOD', block: 'patch', offset: 58, min: 0, max: 2, default: 0, values: ['OFF', 'AUTO', 'MANUAL'] },
  { name: 'toneControlBass', label: 'TONE CTRL BASS', block: 'patch', offset: 59, min: 0, max: 127, default: 108 },
  { name: 'toneControlTreble', label: 'TONE CTRL TREBLE', block: 'patch', offset: 60, min: 0, max: 127, default: 76 },
  { name: 'chorusType', label: 'CHORUS TYPE', block: 'patch', offset: 61, min: 0, max: 11, default: 0, values: ['SUPER CHORUS SLW', 'SUPER CHORUS MID', 'SUPER CHORUS FST', 'SUPER CHORUS CLR', 'FLANGER SLOW', 'FLANGER DEEP', 'FLANGER FAST', 'DEEP PHASING SLW', 'JET PHASING', 'TWISTING', 'FREEZE PHASE 1', 'FREEZE PHASE 2'] },
  { name: 'chorusLevel', label: 'CHORUS LEVEL', block: 'patch', offset: 62, min: 0, max: 127, default: 50 },
  { name: 'delayType', label: 'DELAY TYPE', block: 'patch', offset: 63, min: 0, max: 4, default: 0, values: ['PANNING L->R', 'PANNING R->L', 'PANNING SHORT', 'MONO SHORT', 'MONO LONG'] },
  { name: 'delayTime', label: 'DELAY TIME', block: 'patch', offset: 64, min: 0, max: 127, default: 90 },
  { name: 'delayFeedback', label: 'DELAY FEEDBACK', block: 'patch', offset: 65, min: 0, max: 127, default: 50 },
  { name: 'delayLevel', label: 'DELAY LEVEL', block: 'patch', offset: 66, min: 0, max: 127, default: 30 },
  { name: 'bendRangeUp', label: 'BEND RANGE UP', block: 'patch', offset: 67, min: 0, max: 24, default: 2 },
  { name: 'bendRangeDown', label: 'BEND RANGE DOWN', block: 'patch', offset: 68, min: 0, max: 24, default: 2 },
  { name: 'portamentoSwitch', label: 'PORTAMENTO', block: 'patch', offset: 69, min: 0, max: 1, default: 0, values: ['OFF', 'ON'] },
  { name: 'portamentoTime', label: 'PORTAMENTO TIME', block: 'patch', offset: 70, min: 0, max: 127, default: 40 },
  { name: 'monoSwitch', label: 'MONO', block: 'patch', offset: 71, min: 0, max: 1, default: 0, values: ['OFF', 'ON'] },
  { name: 'legatoSwitch', label: 'LEGATO', block: 'patch', offset: 72, min: 0, max: 1, default: 0, values: ['OFF', 'ON'] },
  { name: 'oscillatorShift', label: 'OSCILLATOR SHIFT', block: 'patch', offset: 73, min: 0, max: 4, default: 2 },
  { name: 'keyMode', label: 'KEY MODE', block: 'common', offset: 16, min: 0, max: 2, default: 1, values: ['SINGLE', 'DUAL', 'SPLIT'] },
];

/** The DT1 messages that set one parameter: both patches, or the performance's common block. */
export function jl8000ParamMessages(p: Jl8000Param, value: number): Uint8Array[] {
  if (p.block === 'common') return [dt1(BLOCKS.common.at + p.offset, [value])];
  return [dt1(BLOCKS.upper.at + p.offset, [value]), dt1(BLOCKS.lower.at + p.offset, [value])];
}
