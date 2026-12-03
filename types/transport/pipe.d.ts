export declare const CHUNK = 128;
export declare const CTRL: {
    readonly active: 0;
    readonly wake: 1;
    readonly underruns: 2;
    readonly missingFrames: 3;
    readonly queue: 4;
    readonly late: 5;
    readonly rejected: 6;
    readonly playSeq: 7;
    readonly playLo: 8;
    readonly playHi: 9;
    readonly offsetLo: 14;
    readonly offsetHi: 15;
    readonly lowWater: 16;
};
export interface PipeStorage {
    audio: SharedArrayBuffer;
    control: SharedArrayBuffer;
}
export declare function allocatePipe(frames: number): PipeStorage;
/** A single producer and consumer exchange complete stereo frames, including across wrap. */
export declare class AudioPipe {
    readonly control: Int32Array;
    readonly produced: BigInt64Array;
    private ring;
    private hist;
    private maxMicros;
    private lowWater;
    private lastPlayback;
    private lastContextOffset;
    private scratch;
    constructor(storage: PipeStorage);
    get availableFrames(): number;
    get writableFrames(): number;
    write(left: Float32Array, right: Float32Array, count: number): void;
    /** Audio thread: no waits, temporary views, allocations or fixed-quantum assumption. */
    read(left: Float32Array, right: Float32Array): number;
    publishPlayback(frames: number, contextOffset: number): void;
    private readPlayback;
    get outputFrames(): number;
    get contextFrameOffset(): number | undefined;
    /** One writer per histogram. Fine bins below 2 ms, then 128 us and 1024 us bins; overflow uses the observed maximum. */
    recordMicros(side: 'producer' | 'worklet', microseconds: number): void;
    timing(side: 'producer' | 'worklet'): {
        samples: number;
        p99UpperUs: number;
        maxUs: number;
    };
    wake(): void;
}
