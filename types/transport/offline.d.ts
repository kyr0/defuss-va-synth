import { Session, type DeviceOptions } from './session.ts';
import { type TimedMidi } from './events.ts';
export declare class OfflineVaSynth extends Session {
    private readonly sampleRate;
    private constructor();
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
