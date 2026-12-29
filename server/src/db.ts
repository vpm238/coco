import { DatabaseSync } from "node:sqlite";

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE,
      country TEXT NOT NULL, goal TEXT NOT NULL, washes_per_week INTEGER NOT NULL,
      sensitivities TEXT NOT NULL, consent_at TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS checkins (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL, photo TEXT NOT NULL, symptoms TEXT NOT NULL, note TEXT NOT NULL,
      status TEXT NOT NULL, message TEXT, assessment TEXT, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS checkins_user ON checkins(user_id, created_at);
    CREATE TABLE IF NOT EXISTS routines (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      items TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS uses (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sku TEXT NOT NULL, day TEXT NOT NULL, slot TEXT NOT NULL,
      PRIMARY KEY (user_id, sku, day, slot)
    );
    CREATE TABLE IF NOT EXISTS shipments (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL, items TEXT NOT NULL, reason TEXT NOT NULL,
      total_cents INTEGER NOT NULL, currency TEXT NOT NULL, checkout_url TEXT, tracking_url TEXT,
      external_order_id TEXT, checkout_id TEXT, delivered_on TEXT, moved_on TEXT, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS shipments_external ON shipments(external_order_id);
    CREATE TABLE IF NOT EXISTS moods (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL, mood TEXT NOT NULL, PRIMARY KEY (user_id, day)
    );
    CREATE TABLE IF NOT EXISTS meds (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL, kind TEXT NOT NULL, slots TEXT NOT NULL,
      started_on TEXT, doses_left INTEGER
    );
    CREATE TABLE IF NOT EXISTS doses (
      med_id TEXT NOT NULL REFERENCES meds(id) ON DELETE CASCADE,
      day TEXT NOT NULL, slot TEXT NOT NULL, PRIMARY KEY (med_id, day, slot)
    );
    CREATE TABLE IF NOT EXISTS facts (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL, day TEXT
    );
    CREATE TABLE IF NOT EXISTS seen (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      moment TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (user_id, moment)
    );
    CREATE TABLE IF NOT EXISTS tally (
      day TEXT NOT NULL, what TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, what)
    );
    CREATE TABLE IF NOT EXISTS messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL, text TEXT NOT NULL, surface TEXT, created_at TEXT NOT NULL
    );
  `);
  return db;
}
