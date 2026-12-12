/**
 * The Vaccine B sound parameters a host sets by name: the 197 public single parameters of pages A and B in
 * param-table.ts, each sent as the parameter change the edit buffer takes (protocol.ts paramChange).
 * Why no fixed defaults: the sound at power-on is a program of the user's own firmware, which this package does not hold.
 * `default` is a neutral knob position (the centre of a bipolar parameter, else its minimum) for a host's reset, not the
 * value the instrument starts with; read those with the live instrument's values().
 * VERIFIED: docs/vaccine_b/src/protocol.test.ts reads page A and page B changes back from the real engine.
 */
import { type ParamDef } from './param-table.ts';
export interface VirusParam {
    readonly name: string;
    readonly label: string;
    readonly min: number;
    readonly max: number;
    readonly default: number;
    readonly values?: readonly string[];
    readonly def: ParamDef;
}
export declare const VIRUS_PARAMS: readonly VirusParam[];
/** A single's byte for a parameter: page A, then page B. */
export declare const virusOffset: (def: ParamDef) => number;
export declare const virusParamMessages: (p: VirusParam, value: number) => Uint8Array[];
