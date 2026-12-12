export type ParamDef = {
    page: 'A' | 'B';
    index: number;
    name: string;
    min: number;
    max: number;
    list: string;
    bipolar: boolean;
};
export declare const PARAM_DEFS: ParamDef[];
export declare const VALUE_LISTS: Record<string, string[]>;
