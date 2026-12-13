export type Model = 'jp8000' | 'virus-b' | 'nord2x';
export type Execution = 'jit' | 'interpreter' | 'desktop-jit';
export interface Device {
    render(left: Float32Array, right: Float32Array, offset: number, count: number): void;
    midi(packet: Uint8Array): void;
    /** The MIDI the instrument sent since the last call, as whole messages in order; empty when there is none. */
    takeMidiOut(): Uint8Array;
    stats(): Record<string, number>;
    close(): void;
}
/** The free/libre JL8000 firmware that firmware/jp8000-free.bin ships: built from jl8000-firmware-oss
 *  (GPL-3.0-or-later; firmware/README.md names the source revision). */
export declare const FREE_JP8000_SHA256 = "b24e3e3c7e38c814ce9a2114e2f5564233fe838e6963791b5a8b9697ad3b7a26";
/** The free/libre Virus B firmware that firmware/vaccine-b-free.bin ships: built from vaccine-b-firmware-oss
 *  (GPL-3.0-or-later; firmware/README.md names the source revision). */
export declare const FREE_VIRUS_B_SHA256 = "39c3c847c58dcc02719bfb8589de782d6f9b183eb1705ee6d80c960896013e0a";
/** The flash images this release boots without allowUnverifiedFirmware, by SHA-256: each instrument's supported
 *  original release and its free firmware. Why exact hashes rather than a format check: the board emulator
 *  runs whatever code an image holds, so only images whose behaviour the tests have rendered are listed
 *  (tests/firmware.test.ts). */
export declare const FIRMWARE: Record<string, {
    model: 'jp8000' | 'virus-b';
    variant: string;
}>;
/** The SHA-256 of a 512 KiB image and, when FIRMWARE lists it, its instrument and release; an unlisted image, such
 *  as a rebuilt firmware, gets neither and boots only with allowUnverifiedFirmware. */
export declare function describeFirmware(bytes: Uint8Array): Promise<{
    sha256: string;
    model?: 'jp8000' | 'virus-b';
    variant?: string;
}>;
/** Local-only identity check before giving a full ROM to the board emulator. */
export declare function identifyFirmware(bytes: Uint8Array): Promise<'jp8000' | 'virus-b'>;
/** `realtime` paces the Virus region compiler for a live render loop (createDspJit). `allowUnverified` boots a
 *  512 KiB image no supported revision matches, such as a rebuilt firmware, as `model`; a supported revision must
 *  still be `model`'s. A hash allow-list cannot serve a firmware that changes with every build.
 *  VERIFIED: the jl8000-firmware-oss image c01ec4bb rendered in jit, interpreter and desktop-jit through this path,
 *  its jit PCM identical to its interpreter PCM. */
export declare function openDevice(model: Model, firmware: Uint8Array, outputRate: number, assets: URL, mode?: Execution, realtime?: boolean, allowUnverified?: boolean): Promise<Device>;
