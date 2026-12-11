/**
 * The LA-303 as a Device: one WebAssembly instance holds the uCOM-43 controller, its battery RAM and the circuit voice
 * (native/la303/engine). Why the shared Device interface rather than an LA-303 API of its own: the live worker, the
 * offline Session, scheduling and MIDI-out handling stay one code path for every model, as for the LS-101. Panel,
 * pattern, memory and real-time clock messages travel as SysEx (protocol.ts) because the transport carries channel
 * messages and SysEx only. VERIFIED: tests/la303/device.test.ts drives both factories, memory writes and MIDI clock.
 */
import type { Device } from '../device.ts';
/** Live and offline sessions own separate WASM instances. A supplied 2 KiB program runs on the same board. */
export declare function openLa303Device(rate: number, assets: URL, firmware?: Uint8Array): Promise<Device>;
