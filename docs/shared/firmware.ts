/**
 * The flash image a site's instrument boots, when the user chose one: it stays in this browser (IndexedDB) and is never
 * uploaded. A .bin of 512 KiB is read as it is (demo/firmware.ts). IndexedDB rather than localStorage: it keeps the
 * bytes as they are, where localStorage would need them encoded as text.
 * VERIFIED: both browser_check.py load an image, which boots; the JL8000's forgets it and boots the free firmware again.
 */
export { readFirmware } from '../../demo/firmware.ts';

const STORE = 'firmware', KEY = 'user';
export type Stored = { name: string; bytes: Uint8Array };
/** The user's image for one instrument, in that instrument's own IndexedDB database. */
export function imageStore(name: string) {
  const db = () => new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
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
  return {
    load: () => run<Stored | undefined>('readonly', (s) => s.get(KEY)),
    save: (image: Stored) => run('readwrite', (s) => s.put(image, KEY)),
    forget: () => run('readwrite', (s) => s.delete(KEY)),
  };
}
