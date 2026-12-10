/**
 * The LS-101 as a Device: one WebAssembly instance holds the voice, the 80C49 and its board (native/ls101), rendered in
 * 128-frame blocks; the controller runs inside render(). Why the same Device interface as the firmware models: the live
 * worker, the offline Session and their scheduling, preroll and MIDI-out handling stay one code path for every model.
 * Sequence import and readout go through the controller's RAM, the same steps its LOAD entry writes.
 */
import type { Device } from '../device.ts';
export declare function openLs101Device(rate: number, assets: URL, preroll?: number): Promise<Device>;
