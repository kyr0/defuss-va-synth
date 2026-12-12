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
export declare const JL8000_PARAMS: readonly Jl8000Param[];
/** The DT1 messages that set one parameter: both patches, or the performance's common block. */
export declare function jl8000ParamMessages(p: Jl8000Param, value: number): Uint8Array[];
