const size = 512 * 1024;

/** A raw 512 KiB flash image, as a .bin file holds it. Archives are not opened: the bundled free firmware needs no
 *  file, and a ROM or a rebuilt image is loaded as the .bin it is, which drops the ZIP parser from the page.
 *  VERIFIED: demo/score.test.ts refuses a short image and a ZIP by their size. */
export async function readFirmware(file: File): Promise<Uint8Array> {
  if (file.size !== size) throw new Error('Choose a 512 KiB .bin flash image.');
  return new Uint8Array(await file.arrayBuffer());
}
