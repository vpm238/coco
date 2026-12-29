/**
 * Stand-ins for node:sqlite and node:fs/promises on Cloudflare. Both keep everything in
 * the Durable Object's own SQLite database, which is private to it and always consistent.
 */
let sql: SqlStorage;
export function use(storage: SqlStorage) {
  sql = storage;
  sql.exec("CREATE TABLE IF NOT EXISTS files (path TEXT NOT NULL, part INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (path, part))");
}

export class DatabaseSync {
  // Cloudflare sets journalling and foreign keys itself and refuses these.
  exec(text: string) { sql.exec(text.replace(/PRAGMA [^;]+;/g, "")); }
  prepare(text: string) {
    return {
      all: (...args: any[]) => sql.exec(text, ...args).toArray(),
      get: (...args: any[]) => sql.exec(text, ...args).toArray()[0],
      run: (...args: any[]) => { sql.exec(text, ...args).toArray(); return { changes: Number(sql.exec("SELECT changes() n").one().n) }; },
    };
  }
}

const PART = 1_000_000; // a single value can hold 2 MB
export const mkdir = async () => {};
export async function writeFile(path: string, bytes: Uint8Array) {
  for (let i = 0; i * PART < bytes.length; i++) sql.exec("INSERT INTO files VALUES (?,?,?)", path, i, new Uint8Array(bytes.subarray(i * PART, (i + 1) * PART)).buffer);
}
export async function readFile(path: string) {
  const parts = sql.exec("SELECT bytes FROM files WHERE path=? ORDER BY part", path).toArray();
  if (!parts.length) throw new Error("No such file");
  return Buffer.concat(parts.map((p) => Buffer.from(p.bytes as ArrayBuffer)));
}
/** Removes a file, or a folder and everything in it. */
export async function rm(path: string) { sql.exec("DELETE FROM files WHERE path=?1 OR substr(path, 1, length(?1)+1)=?1||'/'", path); }
