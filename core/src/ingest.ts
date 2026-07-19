import { db } from "./db.js";
import { config } from "./config.js";
import { discoverTickers, enrichQuotes } from "./yahoo.js";
import { resolveFloat } from "./float.js";
import { computeRv } from "./rv.js";
import { sessionDateET } from "./marketTime.js";
import { logIngestError, yahooBreaker } from "./resilient.js";

export interface TickerSnapshot {
  sym: string;
  price: number | null;
  changePct: number | null;
  volume: number | null;
  rv: number;
  floatM: number | null;
  floatUnknown: boolean;
  marketCapM: number | null;
  excluded: boolean;
  excludeReason: string | null;
}

const upsertWatch = db.prepare(`
  INSERT INTO watchlist (sym, session_date, first_seen_ts)
  VALUES (@sym, @sessionDate, @ts)
  ON CONFLICT(sym, session_date) DO NOTHING
`);

const selectWatchlist = db.prepare<[string], { sym: string }>("SELECT sym FROM watchlist WHERE session_date = ?");

const insertReading = db.prepare(`
  INSERT INTO rv_readings (sym, rv, price, change_pct, volume, ts)
  VALUES (@sym, @rv, @price, @changePct, @volume, @ts)
`);

/**
 * Runs one discovery+enrichment cycle: pulls the screeners, folds newly
 * discovered symbols into today's watch set (so a ticker keeps getting
 * polled once watched, even if it later drops off the screener), batches
 * quote() for the full watch set, computes time-adjusted RV, resolves float
 * (24h cache), and stores a rv_readings row per ticker. Never throws past
 * this function — bad tickers/failed calls are logged to ingest_errors and
 * skipped so one bad symbol can't take down the loop.
 */
export async function runIngestCycle(now: Date = new Date()): Promise<TickerSnapshot[]> {
  const sessionDate = sessionDateET(now);
  const nowIso = now.toISOString();

  if (yahooBreaker.isOpen()) {
    console.warn("[ingest] circuit open — data source degraded, skipping this cycle");
    return [];
  }

  const discovered = await discoverTickers();
  const insertMany = db.transaction((syms: string[]) => {
    for (const sym of syms) upsertWatch.run({ sym, sessionDate, ts: nowIso });
  });
  insertMany(discovered);

  const watchSymbols = selectWatchlist.all(sessionDate).map((r) => r.sym);
  if (watchSymbols.length === 0) return [];

  let quotes: Awaited<ReturnType<typeof enrichQuotes>>;
  try {
    quotes = await enrichQuotes(watchSymbols);
  } catch (err) {
    logIngestError("enrichQuotes failed", undefined, err);
    return [];
  }

  const snapshots: TickerSnapshot[] = [];

  for (const q of quotes) {
    try {
      if (q.regularMarketVolume == null || q.averageDailyVolume3Month == null) {
        logIngestError("missing volume fields", q.symbol, q);
        continue;
      }

      const rv = computeRv(q.regularMarketVolume, q.averageDailyVolume3Month, now);
      const { floatSharesM, marketCapM, unknown } = await resolveFloat(q.symbol, q.marketCap);

      insertReading.run({
        sym: q.symbol,
        rv,
        price: q.regularMarketPrice,
        changePct: q.regularMarketChangePercent,
        volume: q.regularMarketVolume,
        ts: nowIso,
      });

      let excluded = false;
      let excludeReason: string | null = null;
      if (unknown) {
        excluded = true;
        excludeReason = "float unverified";
      } else if ((floatSharesM ?? Infinity) >= config.floatCapM) {
        excluded = true;
        excludeReason = `float ${floatSharesM}M > ${config.floatCapM}M cap`;
      }

      snapshots.push({
        sym: q.symbol,
        price: q.regularMarketPrice,
        changePct: q.regularMarketChangePercent,
        volume: q.regularMarketVolume,
        rv,
        floatM: floatSharesM,
        floatUnknown: unknown,
        marketCapM,
        excluded,
        excludeReason,
      });
    } catch (err) {
      logIngestError("per-ticker enrichment failed", q.symbol, err);
    }
  }

  return snapshots;
}
