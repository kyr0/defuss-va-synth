/** The package root. VERIFIED: scripts/esbuild.mjs bundles it with ./firmware-host.js external, so the firmware host's
 * qualified bytes stay their own module. */
export { identifyFirmware, describeFirmware, FIRMWARE, FREE_JP8000_SHA256, FREE_VIRUS_B_SHA256 } from './firmware-host.js';
export type { ExecutionMode, TimedMidi, ScheduledMidi } from './firmware-host.js';
export * from './synth.ts';
export * from './instrument.ts';
export * from './ls101/protocol.js';
export * from './la303/protocol.js';
export * from './la303/presets.js';
export * from './la303/patterns.js';
export * from './la303/overlap.js';
