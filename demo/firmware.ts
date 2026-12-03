import { unzipSync } from 'fflate';

const size = 512 * 1024;

/** Only raw flash or a single exact-sized flash entry. Metadata folders and other ZIP members stay compressed. */
export async function readFirmware(file: File): Promise<Uint8Array> {
  if (file.size > size * 4 || !file.size)
    throw new Error(
      'Choose a 512 KiB BIN image or its ZIP archive (up to 2 MiB).',
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (
    bytes[0] !== 0x50 ||
    bytes[1] !== 0x4b ||
    bytes[2] !== 3 ||
    bytes[3] !== 4
  ) {
    if (bytes.length !== size)
      throw new Error('Expected exactly 512 KiB of raw flash.');
    return bytes;
  }
  let images = 0;
  const files = unzipSync(bytes, {
    filter: (entry) => {
      if (
        entry.name
          .split('/')
          .some((part) => part.startsWith('.') || part === '__MACOSX') ||
        !/\.(bin|rom)$/i.test(entry.name) ||
        entry.originalSize !== size
      )
        return false;
      if (++images > 1)
        throw new Error(
          'ZIP contains multiple firmware images. Choose a single BIN.',
        );
      return true;
    },
  });
  const result = Object.values(files)[0];
  if (images !== 1 || result?.length !== size)
    throw new Error('ZIP must contain one 512 KiB BIN or ROM file.');
  return result;
}
