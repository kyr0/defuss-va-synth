type Tick = (eram: number, control: number, pc: number) => void;
/** Control half of ERAM::tickCycle: which transactions are pending and where they latch and commit. */
export type EramControl = {
    activeNext: boolean;
    start: number;
    activeCurrent: boolean;
    commit: number;
};
type EramEvent = {
    start: boolean;
    add: number;
    commit: boolean;
    latch: boolean;
};
/** Advance the control state by one cycle exactly like ERAM::tickCycle and report its data-path effects. */
export declare function eramCycle(s: EramControl, ctrl: number, pc: number): EramEvent;
/** Byte addresses of ERAM fields, descriptor words 37 to 47 plus the shared words. */
type EramAt = {
    raw: number;
    data: number;
    pos: number;
    eff: number;
    imm: number;
    high: number;
    wln: number;
    commit: number;
    start: number;
    modeC: number;
    modeN: number;
    activeC: number;
    activeN: number;
    readLatch: number;
    writeLatch: number;
    varOffset: number;
    mask: number;
};
export declare function readEramControl(memory: WebAssembly.Memory, at: EramAt): EramControl;
type Fn = () => void;
export declare function createEspJit(timing?: 'cycle' | 'desktop'): {
    options: {
        defussEspDesktop: boolean;
        defussEspCompile(memory: WebAssembly.Memory, address: number, tick: Tick): Fn | null;
        defussEspRelease(memory: WebAssembly.Memory, address: number): void;
    };
    readonly stats: {
        compiled: number;
        unsupported: number;
        generatedBytes: number;
        compileMs: number;
        cacheHits: number;
        compiledFrames: number;
        interpretedFrames: number;
    };
};
export {};
