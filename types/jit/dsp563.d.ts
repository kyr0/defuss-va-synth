/** Function body with typed locals; indices follow allocation order after the parameters. */
declare class Fn {
    readonly params: number;
    readonly bytes: number[];
    readonly types: number[];
    constructor(params?: number);
    local(type: number): number;
    i32(value: number): void;
    i64(value: bigint): void;
    get(local: number): void;
    set(local: number): void;
    tee(local: number): void;
    op(...ops: number[]): void;
    /** Access at an absolute address (op is a load or store opcode). */
    mem(op: number, address: number): void;
    load(op: number, address: number, local: number): void;
    store(op: number, address: number, local: number): void;
    /** Locals as runs of equal type, then the body. */
    encode(): {
        size: number[];
        head: number[];
        body: number[];
    };
}
/** Compiles the region entered at pc; null if its first instruction has no lowering. */
export declare function compileRegion(memory: WebAssembly.Memory, descAt: number, pc: number, classify: (op: number) => number): {
    fn: Fn;
    starts: number[];
} | null;
export declare function createDspJit(): {
    stats: {
        compiled: number;
        reused: number;
        refused: number;
        generatedBytes: number;
        compileMs: number;
    };
    options: {
        defussDspCompile(memory: WebAssembly.Memory, desc: number, pc: number, classify: (op: number) => number): ((budget: number) => number) | null;
        /** A holder dropped the region (changed code or modes): later compiles at its block starts start fresh. */
        defussDspRelease(run: object): void;
    };
};
export {};
