export type Pull = (count: number) => Float32Array;
export declare class RateConverter {
    readonly inputRate: number;
    readonly outputRate: number;
    private phase;
    private cursor;
    private readonly table;
    private readonly l;
    private readonly r;
    readonly groupDelaySeconds: number;
    constructor(inputRate: number, outputRate: number);
    render(left: Float32Array, right: Float32Array, offset: number, count: number, pull: Pull): void;
}
