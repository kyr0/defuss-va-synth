/**
 * The flash image the instrument boots. There is no free firmware for the Vaccine B, so the page boots only an image
 * the user chose; it stays in this browser (IndexedDB, its own database) and is never uploaded. A .bin of 512 KiB is
 * read as it is (demo/firmware.ts). VERIFIED: browser_check.py loads the user's image, which boots, and forgets it.
 */
import { imageStore } from '../../shared/firmware.ts';
export { readFirmware } from '../../shared/firmware.ts';
export const userFirmware = imageStore('defuss-vaccine-b');
