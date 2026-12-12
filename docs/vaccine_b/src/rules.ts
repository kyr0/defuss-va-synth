import { PARAM_DEFS } from '../../../src/virus/param-table.ts';
import { param, offset, valueText, type ParamDef } from './params.ts';

/**
 * The Vaccine B panel's rules: what a control edits and when a lamp lights, from the edit buffer and the page's own
 * state. The panel (panel.tsx) names them on its controls:
 *  - data-params: the parameter (params.ts) a knob or button edits; several, '|'-separated, are chosen by data-by:
 *    "<parameter>" picks by that parameter's value (FILTER SELECT: 0 filter 1, 1 filter 2, 2 both, which writes both),
 *    "<parameter>>=64" picks the second from 64 up (SHAPE's right half makes WAVE SEL/PW the pulse width);
 *  - data-action: what a button does (main.tsx);
 *  - data-lamp: when an LED lights (lamp() below).
 * Why the page holds these rules: the emulator replaces the instrument's panel controller (protocol.ts), so nothing
 * else would. VERIFIED: site.test.ts checks the rules against the panel; browser_check.py drives the panel.
 */

/** The parameters a control writes now; the first is the one it shows. */
export function targets(params: string, by: string | undefined, single: ArrayLike<number> | undefined): ParamDef[] {
  const defs = params.split('|').map(param);
  if (!by || defs.length === 1) return [defs[0]!];
  const [name, threshold] = by.split('>=');
  const v = single ? single[offset(param(name!))]! : 0;
  if (threshold !== undefined) return [defs[v >= Number(threshold) ? 1 : 0]!];
  return v >= defs.length ? defs : [defs[v]!];
}

/** The LFO AMOUNT steps: a label, the amounts it edits and the destination LEDs it lights (manual: the edited
 *  destination flashes; OSC 1+2 and FILTER 1+2 flash both). */
export const AMOUNTS: Record<'lfo1' | 'lfo2', { label: string; params: string[]; leds: number[] }[]> = {
  lfo1: [
    { label: 'LFO 1 > OSC 1', params: ['Osc1 Lfo1 Amount'], leds: [0] },
    { label: 'LFO 1 > OSC 1+2', params: ['Osc1 Lfo1 Amount', 'Osc2 Lfo1 Amount'], leds: [0, 1] },
    { label: 'LFO 1 > OSC 2', params: ['Osc2 Lfo1 Amount'], leds: [1] },
    { label: 'LFO 1 > PW 1+2', params: ['PW Lfo1 Amount'], leds: [2] },
    { label: 'LFO 1 > RESO 1+2', params: ['Reso Lfo1 Amount'], leds: [3] },
    { label: 'LFO 1 > ASSIGN', params: ['LFO1 Assign Amount'], leds: [4] },
  ],
  lfo2: [
    { label: 'LFO 2 > SHAPE1+2', params: ['Shape Lfo2 Amount'], leds: [0] },
    { label: 'LFO 2 > FILTER 1', params: ['Cutoff1 Lfo2 Amount'], leds: [1] },
    { label: 'LFO 2 > FILT 1+2', params: ['Cutoff1 Lfo2 Amount', 'Cutoff2 Lfo2 Amount'], leds: [1, 2] },
    { label: 'LFO 2 > FILTER 2', params: ['Cutoff2 Lfo2 Amount'], leds: [2] },
    { label: 'LFO 2 > PAN', params: ['Pan Lfo2 Amount'], leds: [3] },
    { label: 'LFO 2 > ASSIGN', params: ['LFO2 Assign Amount'], leds: [4] },
  ],
};
/** Each destination LED's amount: lit while it is not zero (64, the middle of a bipolar amount). */
const DESTINATIONS = { lfo1: ['Osc1 Lfo1 Amount', 'Osc2 Lfo1 Amount', 'PW Lfo1 Amount', 'Reso Lfo1 Amount', 'LFO1 Assign Amount'], lfo2: ['Shape Lfo2 Amount', 'Cutoff1 Lfo2 Amount', 'Cutoff2 Lfo2 Amount', 'Pan Lfo2 Amount', 'LFO2 Assign Amount'] };

/** The menus EDIT, CTRL, EFFECTS and the section EDIT buttons open; PARAMETER steps through them, VALUE edits. */
export const MENUS: Record<string, { title: string; params: string[] }> = {
  edit: { title: 'EDIT', params: ['Patch Volume', 'Panorama', 'Transpose', 'Key Mode', 'Portamento Time', 'Unison Mode', 'Unison Detune', 'Unison Pan Spread', 'Unison Lfo Phase',
    'Assign1 Source', 'Assign1 Destination', 'Assign1 Amount', 'Assign2 Source', 'Assign2 Destination1', 'Assign2 Amount1', 'Assign2 Destination2', 'Assign2 Amount2',
    'Assign3 Source', 'Assign3 Destination1', 'Assign3 Amount1', 'Assign3 Destination2', 'Assign3 Amount2', 'Assign3 Destination3', 'Assign3 Amount3',
    'Lfo3 Rate', 'Lfo3 Shape', 'Lfo3 Mode', 'Lfo3 Keyfollow', 'Lfo3 Destination', 'Osc Lfo3 Amount', 'Lfo3 Fade-In Time', 'Lfo3 Clock'] },
  ctrl: { title: 'CTRL', params: ['Arp Mode', 'Arp Pattern Selct', 'Arp Octave Range', 'Arp Hold Enable', 'Arp Note Length', 'Arp Swing', 'Arp Clock', 'Clock Tempo',
    'Bender Range Up', 'Bender Range Down', 'Bender Scale', 'Control Smooth Mode', 'Soft Knob-1 Single', 'Soft Knob-2 Single',
    'Osc1 Shape Velocity', 'Osc2 Shape Velocity', 'PulseWidth Velocity', 'Fm Amount Velocity', 'Flt1 EnvAmt Velocity', 'Flt2 EnvAmt Velocity',
    'Resonance1 Velocity', 'Resonance2 Velocity', 'Amp Velocity', 'Panorama Velocity'] },
  effects: { title: 'EFFECTS', params: ['Effect Send', 'Delay/Reverb Mode', 'Delay Time', 'Delay Feedback', 'Dly Rate / Rev Decay', 'Dly Depth', 'Delay Lfo Shape', 'Delay Color', 'Delay Clock',
    'Chorus Mix', 'Chorus Rate', 'Chorus Depth', 'Chorus Delay', 'Chorus Feedback', 'Chorus Lfo Shape'] },
  lfo1: { title: 'LFO 1', params: ['Lfo1 Symmetry', 'Lfo1 Clock', 'Lfo1 Mode', 'Lfo1 Keytrigger', 'Lfo1 Keyfollow', 'FiltGain Lfo1 Amount', 'LFO1 Assign Dest'] },
  lfo2: { title: 'LFO 2', params: ['Lfo2 Symmetry', 'Lfo2 Clock', 'Lfo2 Mode', 'Lfo2 Keytrigger', 'Lfo2 Keyfollow', 'FM Lfo2 Amount', 'LFO2 Assign Dest'] },
  osc: { title: 'OSC', params: ['Osc1 Semitone', 'Osc1 Keyfollow', 'Osc2 Keyfollow', 'Osc2 Filt Env Amt', 'FM Filt Env Amt', 'Osc FM Mode', 'Suboscillator Shape',
    'Osc3 Mode', 'Osc3 Volume', 'Osc3 Semitone', 'Osc3 Detune', 'Osc Init Phase', 'Ringmodulator Volume', 'Noise Volume', 'Noise Color'] },
  filter: { title: 'FILTER', params: ['Saturation Curve', 'Filter1 Env Polarity', 'Filter2 Env Polarity', 'Filter2 Cutoff Link', 'Filter Keytrack Base'] },
};

/** What the page shows besides the edit buffer: the open menu and the LFO amount being edited. */
export type Ui = { power: boolean; menu: string | null; amount: { lfo: 'lfo1' | 'lfo2'; step: number } | null };

/** Whether a lamp is off, lit or flashing (data-lamp: "<kind>:<argument>[:<argument>]"). */
export function lamp(spec: string, single: ArrayLike<number> | undefined, ui: Ui): 'off' | 'on' | 'flash' {
  if (!ui.power) return 'off';
  const [kind, a = '', b = ''] = spec.split(':');
  const v = (name: string) => (single ? single[offset(param(name))]! : -1);
  const on = (yes: boolean) => (yes ? 'on' : 'off');
  switch (kind) {
    case 'is': return on(b.split(',').map(Number).includes(v(a)));
    case 'from': return on(v(a) >= Number(b));
    case 'flag': return on(v(a) > 0);
    case 'menu': return on(ui.menu === a);
    case 'single': return 'on';
    case 'select': return on(v('Filter Select') === Number(a) || v('Filter Select') === 2);
    case 'transpose': return on(single !== undefined && Math.max(-2, Math.min(2, Math.round((v('Transpose') - 64) / 12))) === Number(a));
    case 'rate': return 'on';
    case 'dest': {
      const lfo = a as 'lfo1' | 'lfo2', n = Number(b);
      if (ui.amount?.lfo === lfo && AMOUNTS[lfo][ui.amount.step]!.leds.includes(n)) return 'flash';
      return on(single !== undefined && v(DESTINATIONS[lfo][n]!) !== 64);
    }
    default: return 'off';
  }
}

/** The display's text for a parameter: its name, and its value as the instrument names it. */
export const paramLines = (def: ParamDef, value: number): [string, string] => [def.name, valueText(def, value)];

/** Controller numbers of the definable knobs' plain MIDI destinations (the soft-knob list's first entries). */
const CONTROLLERS: Record<string, number> = { ModWheel: 1, Breath: 2, Contr3: 3, Foot: 4, Data: 6, Balance: 8, Contr9: 9, Expression: 11, Contr12: 12, Contr13: 13, Contr14: 14, Contr15: 15, Contr16: 16 };
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** What a DEFINABLE knob drives: the patch's destination for it (its soft-knob parameter), as a MIDI controller or one
 *  of the table's parameters by name; null for Off or a destination the table does not name alike. */
export function definableTarget(destination: string): { cc: number } | { def: ParamDef } | null {
  if (CONTROLLERS[destination] !== undefined) return { cc: CONTROLLERS[destination]! };
  const want = squash(destination);
  const def = PARAM_DEFS.find((p) => squash(p.name) === want);
  return def ? { def } : null;
}
