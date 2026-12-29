import initSqlJs, { type Database } from "sql.js";
import { load, save } from "./files.ts";

const FILE = "app.db";
let engine: Awaited<ReturnType<typeof initSqlJs>>;
let saved: Uint8Array | undefined;
/** Must finish before the database is opened. Says whether there was anything to restore. */
export async function prepare(wasm: string) {
  [engine, saved] = await Promise.all([initSqlJs({ locateFile: () => wasm }), load(FILE)]);
  return !!saved;
}

/** The part of node:sqlite that the server uses, on SQLite compiled for browsers. */
export class DatabaseSync {
  private db: Database = new engine.Database(saved);
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor() { addEventListener("pagehide", () => { if (this.timer) void this.flush(); }); }

  exec(sql: string) { this.db.exec(sql); this.touch(); }
  prepare(sql: string) {
    const rows = (args: any[], limit = Infinity) => {
      const s = this.db.prepare(sql); const out: Record<string, unknown>[] = [];
      try { s.bind(args); while (out.length < limit && s.step()) out.push(s.getAsObject()); } finally { s.free(); }
      return out;
    };
    return {
      all: (...args: any[]) => rows(args),
      get: (...args: any[]) => rows(args, 1)[0],
      run: (...args: any[]) => { rows(args); this.touch(); return { changes: this.db.getRowsModified() }; },
    };
  }
  private touch() { clearTimeout(this.timer); this.timer = setTimeout(() => void this.flush(), 100); }
  private async flush() {
    clearTimeout(this.timer); this.timer = undefined;
    const bytes = this.db.export();
    this.db.exec("PRAGMA foreign_keys = ON"); // exporting resets it
    await save(FILE, bytes);
  }
}
