import { PARAM_DEFS, VALUE_LISTS, type ParamDef } from '../../../src/virus/param-table.ts';
import { PAGE_A, PAGE_B, type Page } from '../../../src/virus/protocol.ts';

export type { ParamDef };
const byName = new Map(PARAM_DEFS.map((p) => [p.name, p]));

/** A parameter by its table name; a name the table lacks is a programming error. */
export function param(name: string): ParamDef {
  const p = byName.get(name);
  if (!p) throw new Error(`No parameter named ${name}`);
  return p;
}
/** Its byte in a single's 256 bytes (page A, then page B), and its SysEx page. */
export const offset = (p: ParamDef) => (p.page === 'A' ? 0 : 128) + p.index;
export const pageOf = (p: ParamDef): Page => (p.page === 'A' ? PAGE_A : PAGE_B);

/** The value as the display shows it: a list's name, or the number in the parameter's own scale.
 *  VERIFIED: site.test.ts reads routing 3 as Split and semitone 76 as +12. */
export function valueText(p: ParamDef, value: number): string {
  if (p.list === 'unsignedZero') return String(value);
  if (p.list === 'unsignedOne') return String(value + 1);
  if (p.list === 'signed') return value === 64 ? '0' : value < 64 ? String(value - 64) : `+${value - 64}`;
  return VALUE_LISTS[p.list]?.[value] ?? String(value);
}
