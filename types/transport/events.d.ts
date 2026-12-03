export interface ScheduledMidi {
    frame: number;
    bytes: Uint8Array;
}
export interface TimedMidi {
    time: number;
    bytes: Uint8Array;
}
/** Round nonnegative seconds to the nearest output frame; exact half frames round forward. */
export declare function secondsToFrames(events: readonly TimedMidi[], sampleRate: number, contextOffset?: number): ScheduledMidi[];
/** Stable bounded heap. Validation and byte ownership are settled at submission. */
export declare class FrameQueue {
    readonly capacity: number;
    readonly byteCapacity: number;
    private heap;
    private sequence;
    queuedBytes: number;
    lateEvents: number;
    droppedBatches: number;
    constructor(capacity?: number, byteCapacity?: number);
    get size(): number;
    get nextFrame(): number;
    schedule(batch: readonly ScheduledMidi[]): void;
    takeDue(frame: number): Uint8Array | undefined;
    clear(): void;
}
/** Raw channel-voice or SysEx stream. A packet takes the timestamp of its final byte. */
export declare class MidiStream {
    private readonly maxBytes;
    private running;
    private pending;
    constructor(maxBytes?: number);
    reset(): void;
    push(bytes: Uint8Array, frame: number, queue: FrameQueue): void;
}
