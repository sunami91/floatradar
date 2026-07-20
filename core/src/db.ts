import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// core/src (or core/dist when compiled) -> repo root -> data/
const dataDir = path.resolve(__dirname, "../../data");
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, "floatradar.sqlite");

export const db = new Database(dbPath);
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS watchlist (
    sym TEXT NOT NULL,
    session_date TEXT NOT NULL,
    first_seen_ts TEXT NOT NULL,
    PRIMARY KEY (sym, session_date)
  );

  CREATE TABLE IF NOT EXISTS rv_readings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sym TEXT NOT NULL,
    rv INTEGER NOT NULL,
    price REAL,
    change_pct REAL,
    volume INTEGER,
    ts TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_rv_readings_sym_ts ON rv_readings (sym, ts);

  CREATE TABLE IF NOT EXISTS ticker_meta (
    sym TEXT PRIMARY KEY,
    float_shares_m REAL,
    market_cap_m REAL,
    float_unknown INTEGER NOT NULL DEFAULT 0,
    sector TEXT,
    industry TEXT,
    cached_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ingest_errors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    sym TEXT,
    message TEXT NOT NULL,
    raw TEXT
  );

  CREATE TABLE IF NOT EXISTS halt_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sym TEXT NOT NULL,
    issue_name TEXT,
    market TEXT,
    reason_code TEXT,
    halt_at TEXT NOT NULL,
    resumed_at TEXT,
    ts TEXT NOT NULL,
    UNIQUE (sym, halt_at)
  );
  CREATE INDEX IF NOT EXISTS idx_halt_events_sym ON halt_events (sym);

  CREATE TABLE IF NOT EXISTS news_cache (
    sym TEXT PRIMARY KEY,
    headline TEXT,
    url TEXT,
    published_at TEXT,
    fetched_at TEXT NOT NULL
  );
`);

/**
 * CREATE TABLE IF NOT EXISTS won't add columns to a table that already exists,
 * so databases created before a column was introduced need it patched in.
 * Idempotent: checks the live schema and only adds what's missing.
 */
function addColumnIfMissing(table: string, column: string, type: string): boolean {
  const cols = db.prepare<[], { name: string }>(`PRAGMA table_info(${table})`).all();
  if (cols.some((c) => c.name === column)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  return true;
}

const sectorAdded = addColumnIfMissing("ticker_meta", "sector", "TEXT");
addColumnIfMissing("ticker_meta", "industry", "TEXT");
addColumnIfMissing("ticker_meta", "sector_checked_at", "TEXT");

// Rows cached before sector existed are complete as far as the 24h TTL is
// concerned, so they'd serve a null sector for a full day. Expire them once so
// the next cycle refetches each ticker's profile; normal caching resumes after.
if (sectorAdded) {
  db.exec("UPDATE ticker_meta SET cached_at = '1970-01-01T00:00:00.000Z'");
}
