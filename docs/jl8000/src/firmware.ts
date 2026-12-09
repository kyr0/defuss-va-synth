/**
 * The flash image the JL8000 boots: the bundled free firmware, or an image the user chose, kept in this browser
 * (docs/shared/firmware.ts). VERIFIED: browser_check.py loads an original vendor image, which boots, and forgetting it
 * brings the free firmware back.
 */
import { imageStore } from '../../shared/firmware.ts';
export { readFirmware } from '../../shared/firmware.ts';
export const freeFirmwareUrl = new URL('./lib/jp8000-free.bin', location.href);

const jl8000 = imageStore('defuss-jp8000');
export const loadUserFirmware = jl8000.load, saveUserFirmware = jl8000.save, forgetUserFirmware = jl8000.forget;
