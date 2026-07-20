import { db } from "./db.js";
import { resolveFloat } from "./float.js";
import { sessionDateET } from "./marketTime.js";
import { computeRv } from "./rv.js";
import { enrichQuotes } from "./yahoo.js";

/**
 * Manual ticker adds. Discovery normally comes from Yahoo's screeners, but a
 * user watching something the screeners haven't picked up needs a way in.
 * An added ticker joins today's watch set and is then polled by the regular
 * ingest cycle like any discovered one.
 */

export interface AddTickerResult {
  ok: boolean;
  sym: string;
  sector: string | null;
  /** Present when ok is false — safe to show to the user. */
  reason?: string;
}

/** Yahoo symbols: letters, digits, dot and dash (BRK.B, RDS-A). */
const SYMBOL_RE = /^[A-Z][A-Z0-9.-]{0,9}$/;

const upsertWatch = db.prepare(`
  INSERT INTO watchlist (sym, session_date, first_seen_ts)
  VALUES (@sym, @sessionDate, @ts)
  ON CONFLICT(sym, session_date) DO NOTHING
`);

const insertReading = db.prepare(`
  INSERT INTO rv_readings (sym, rv, price, change_pct, volume, ts)
  VALUES (@sym, @rv, @price, @changePct, @volume, @ts)
`);

export async function addWatchedTicker(raw: string, now: Date = new Date()): Promise<AddTickerResult> {
  const sym = raw.trim().toUpperCase();
  if (!SYMBOL_RE.test(sym)) {
    return { ok: false, sym, sector: null, reason: "not a valid ticker symbol" };
  }

  let quote;
  try {
    const quotes = await enrichQuotes([sym]);
    quote = quotes[0];
  } catch {
    return { ok: false, sym, sector: null, reason: "could not reach Yahoo — try again" };
  }

  // Yahoo answers for unknown symbols with an empty/priceless quote rather than
  // an error, so absence of a price is how a bad symbol actually surfaces.
  if (!quote || quote.regularMarketPrice == null) {
    return { ok: false, sym, sector: null, reason: "no such ticker on Yahoo" };
  }

  const { sector } = await resolveFloat(sym, quote.marketCap);

  const nowIso = now.toISOString();
  upsertWatch.run({ sym, sessionDate: sessionDateET(now), ts: nowIso });

  // Seed one reading immediately. The view layer builds tickers from
  // rv_readings, so without this the ticker stays invisible until the next
  // poll cycle — up to pollSecs of the user staring at nothing after adding it.
  if (quote.regularMarketVolume != null && quote.averageDailyVolume3Month != null) {
    insertReading.run({
      sym,
      rv: computeRv(quote.regularMarketVolume, quote.averageDailyVolume3Month, now),
      price: quote.regularMarketPrice,
      changePct: quote.regularMarketChangePercent,
      volume: quote.regularMarketVolume,
      ts: nowIso,
    });
  }

  return { ok: true, sym, sector };
}
