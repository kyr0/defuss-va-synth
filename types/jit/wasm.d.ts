/** Small Wasm binary encoder for straight-line, void ESP sample functions. */
export declare function unsigned(value: number): number[];
/** Growable byte buffer. VERIFIED: plain number arrays boxed every byte and the builder rendered the JP score 5 to 8% slower. */
declare class Bytes {
    data: Uint8Array;
    length: number;
    constructor(capacity?: number);
    reserve(n: number): void;
    byte(b: number): void;
    unsigned(value: number): void;
    signed(value: number): void;
    append(bytes: ArrayLike<number>): void;
    view(): Uint8Array<ArrayBufferLike>;
}
export declare class Body {
    readonly out: Bytes;
    locals: number;
    local(): number;
    constant(value: number): void;
    get(local: number): void;
    set(local: number): void;
    tee(local: number): void;
    op(...ops: number[]): void;
    memory(op: number, offset?: number, alignment?: number): void;
    load(address: number, op?: number, align?: number): void;
    save(address: number, local: number, op?: number, align?: number): void;
    assign(local: number, address: number, op?: number, align?: number): void;
    /** Sign-extend a value in the low bits of an i32. */
    sign(bits: number): void;
    /** Direct call to function `index` of the same module. */
    call(index: number): void;
}
/**
 * Module importing memory e.m and eramTick(eram*,control,pc) e.t as function 0. Each body is a void function
 * numbered from 1 in order; the last one is exported as run.
 */
export declare function build(shared: boolean, bodies: Body[]): Uint8Array<ArrayBuffer>;
export declare function dispatch(functions: (() => void)[]): () => void;
export {};
