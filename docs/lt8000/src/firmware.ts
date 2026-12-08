/**
 * The flash image the instrument boots: the bundled free firmware, or an image the user chose, which stays in this
 * browser (IndexedDB) and is never uploaded. A .bin of 512 KiB is read as it is (demo/firmware.ts). IndexedDB rather
 * than localStorage: it keeps the bytes as they are, where localStorage would need them encoded as text.
 * VERIFIED: browser_check.py loads an original vendor image, which boots, and forgetting it brings the free firmware back.
 */
export { readFirmware } from '../../../demo/firmware.ts';
export const freeFirmwareUrl = new URL('./lib/jp8000-free.bin', location.href);

const DB = 'defuss-jp8000', STORE = 'firmware', KEY = 'user';
function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}
async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = work(d.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally { d.close(); }
}
export type Stored = { name: string; bytes: Uint8Array };
export const loadUserFirmware = () => run<Stored | undefined>('readonly', (s) => s.get(KEY));
export const saveUserFirmware = (image: Stored) => run('readwrite', (s) => s.put(image, KEY));
export const forgetUserFirmware = () => run('readwrite', (s) => s.delete(KEY));
