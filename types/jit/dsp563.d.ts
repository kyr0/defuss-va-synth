/** Function body with typed locals; indices follow allocation order after the parameters. */
declare class Fn {
    readonly params: number;
    readonly bytes: number[];
    readonly types: number[];
    /** Bytes of another function body spliced in at `insertAt` when encoding, without copying them here. */
    inserted: number[];
    insertAt: number;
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
        body: number[][];
    };
}
/** One observed version of a patched instruction: its opcode and extension word. */
type Variant = {
    op: number;
    ext?: number;
};
/** Compiles the region entered at pc; null if its first instruction has no lowering. */
export declare function compileRegion(memory: WebAssembly.Memory, descAt: number, pc: number, classify: (op: number) => number, covered?: {
    has(pc: number): boolean;
}, volatile?: ReadonlyMap<number, Variant[]>, id?: number, backedge?: boolean): {
    fn: Fn;
    starts: number[];
    links: number[];
    code: [number, Variant][];
} | null;
type Run = (budget: number, done?: number) => number;
/**
 * With `realtime`, compiling may take at most a quarter of wall time beyond an 8 ms burst; later requests are
 * deferred (the engine asks again shortly), so a burst of new hot code cannot stall a live render past its ring.
 * VERIFIED: on the Virus score the first note made about 1,450 regions hot within half a second (105 ms of
 * compiling), and an eight-module live rack then underran; offline rendering compiles at once.
 */
export declare function createDspJit({ realtime }?: {
    realtime?: boolean;
}): {
    stats: {
        compiled: number;
        reused: number;
        refused: number;
        generatedBytes: number;
        compileMs: number;
        patched: number;
        retired: number;
        deferred: number;
    };
    options: {
        defussDspCompile(memory: WebAssembly.Memory, desc: number, pc: number, classify: (op: number) => number, backedge?: Function): false | Run | null;
        /** A holder dropped the region (changed code or modes): later compiles at its block starts start fresh. */
        defussDspRelease(run: object): void;
    };
};
export {};
