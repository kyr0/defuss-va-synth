export type Model = 'jp8000' | 'virus-b' | 'nord2x';
export type Execution = 'jit' | 'interpreter' | 'desktop-jit';
export interface Device {
    render(left: Float32Array, right: Float32Array, offset: number, count: number): void;
    midi(packet: Uint8Array): void;
    stats(): Record<string, number>;
    close(): void;
}
/** Local-only identity check before giving a full ROM to the board emulator. */
export declare function identifyFirmware(bytes: Uint8Array): Promise<'jp8000' | 'virus-b'>;
/** `realtime` paces the Virus region compiler for a live render loop (createDspJit). */
export declare function openDevice(model: Model, firmware: Uint8Array, outputRate: number, assets: URL, mode?: Execution, realtime?: boolean): Promise<Device>;
