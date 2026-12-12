/**
 * The Vaccine B sound parameters a host sets by name: the 197 public single parameters of pages A and B in
 * param-table.ts, each sent as the parameter change the edit buffer takes (protocol.ts paramChange).
 * Why no fixed defaults: the sound at power-on is a program of the user's own firmware, which this package does not hold.
 * `default` is a neutral knob position (the centre of a bipolar parameter, else its minimum) for a host's reset, not the
 * value the instrument starts with; read those with the live instrument's values().
 * VERIFIED: docs/vaccine_b/src/protocol.test.ts reads page A and page B changes back from the real engine.
 */
import { PARAM_DEFS, VALUE_LISTS, type ParamDef } from './param-table.ts';
import { PAGE_A, PAGE_B, paramChange } from './protocol.ts';

export interface VirusParam {
  readonly name: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly default: number;
  readonly values?: readonly string[];
  readonly def: ParamDef;
}

/** "FM Filt Env Amt" -> "fmFiltEnvAmt", "Osc1 Shape" -> "osc1Shape". */
const identifier = (label: string) =>
  label.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w, i) => (i ? w[0]!.toUpperCase() + w.slice(1) : w.toLowerCase())).join('');

export const VIRUS_PARAMS: readonly VirusParam[] = PARAM_DEFS.map((def) => {
  const list = VALUE_LISTS[def.list];
  const values = def.min === 0 && list && list.length > def.max ? list.slice(0, def.max + 1) : undefined;
  const neutral = def.bipolar ? Math.min(def.max, Math.max(def.min, 64)) : def.min;
  return { name: identifier(def.name), label: def.name, min: def.min, max: def.max, default: neutral, ...(values ? { values } : {}), def };
});

/** A single's byte for a parameter: page A, then page B. */
export const virusOffset = (def: ParamDef) => (def.page === 'A' ? 0 : 128) + def.index;
export const virusParamMessages = (p: VirusParam, value: number): Uint8Array[] =>
  [paramChange(p.def.page === 'A' ? PAGE_A : PAGE_B, p.def.index, value)];
