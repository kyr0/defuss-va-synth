/**
 * The firmware models' public host (JL8000, Virus B), bundled on its own as dist/firmware-host.js. Why a separate bundle
 * from dist/index.js: the release receipts pin this bundle's bytes (scripts/check-release.mjs), so the LS-101 entry
 * points added in src/index.ts leave the firmware models' qualification valid. VERIFIED: the bundle is byte-identical to
 * the dist/index.js the receipts qualified.
 */
export * from './transport/index.ts';
export { identifyFirmware, describeFirmware, FIRMWARE, FREE_JP8000_SHA256, FREE_VIRUS_B_SHA256 } from './device.ts';
