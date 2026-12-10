import { Session, type DeviceOptions } from './session.ts';
import { type TimedMidi } from './events.ts';
import type { RenderDevice } from './session.ts';
export declare class OfflineVaSynth extends Session {
    private readonly sampleRate;
    protected constructor(device: RenderDevice, preroll: number, sampleRate: number);
    /** Seconds since musical frame zero, after any explicit preroll. */
    scheduleTimed(events: readonly TimedMidi[]): void;
    static open(options: DeviceOptions & {
        sampleRate: number;
    }): Promise<OfflineVaSynth>;
    render(frames: number): {
        left: Float32Array;
        right: Float32Array;
    };
}
