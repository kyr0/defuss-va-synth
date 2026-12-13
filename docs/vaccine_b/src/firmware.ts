/**
 * The flash image the Vaccine B boots: the bundled free firmware (firmware/vaccine-b-free.bin, copied into lib/ by
 * make docs), or an image the user chose, kept in this browser (IndexedDB, its own database) and never uploaded. A .bin
 * of 512 KiB is read as it is (demo/firmware.ts). VERIFIED: browser_check.py boots the free firmware, loads the user's
 * image, which boots, and forgetting it brings the free firmware back.
 */
import { imageStore } from '../../shared/firmware.ts';
export { readFirmware } from '../../shared/firmware.ts';
export const freeFirmwareUrl = new URL('./lib/vaccine-b-free.bin', location.href);
export const userFirmware = imageStore('defuss-vaccine-b');
