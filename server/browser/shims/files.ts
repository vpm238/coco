/** Photos and the database live in this browser's own storage. */
const open = new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open("coco", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("files");
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await open).transaction("files", mode);
  const r = work(tx.objectStore("files"));
  return new Promise((ok, no) => { tx.oncomplete = () => ok(r.result); tx.onerror = tx.onabort = () => no(tx.error); });
}
export const load = (path: string) => run<Uint8Array | undefined>("readonly", (s) => s.get(path));
export const save = (path: string, bytes: Uint8Array) => run("readwrite", (s) => s.put(bytes, path));

export const mkdir = async () => {};
export const writeFile = (path: string, bytes: Uint8Array) => save(path, new Uint8Array(bytes));
export async function readFile(path: string) {
  const bytes = await load(path);
  if (!bytes) throw new Error("No such file");
  return Buffer.from(bytes);
}
export const rm = (path: string) => run("readwrite", (s) => s.delete(IDBKeyRange.bound(path, `${path}\uffff`)));
