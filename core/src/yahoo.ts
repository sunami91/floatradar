import YahooFinance from "yahoo-finance2";
import { yahooCall } from "./resilient.js";

// Yahoo's unofficial API drifts from yahoo-finance2's bundled schemas often
// enough that screener()/quote() log a large validation warning dump on
// near-every call even though they still return usable best-effort data.
// Silence that logging; our own resilient.ts wrapper handles real failures.
const yahooFinance = new YahooFinance({
  suppressNotices: ["yahooSurvey"],
  validation: { logErrors: false },
});

const SCREENER_IDS = ["day_gainers", "most_actives", "small_cap_gainers"] as const;
const SCREENER_COUNT = 50;

export interface DiscoveredQuote {
  symbol: string;
  regularMarketPrice: number | null;
  regularMarketChangePercent: number | null;
  regularMarketVolume: number | null;
  averageDailyVolume3Month: number | null;
  averageDailyVolume10Day: number | null;
  marketCap: number | null;
  sharesOutstanding: number | null;
  regularMarketTime: Date | null;
}

/** Union of today's day_gainers / most_actives / small_cap_gainers screeners, deduped by symbol. */
export async function discoverTickers(): Promise<string[]> {
  const symbols = new Set<string>();

  for (const scrId of SCREENER_IDS) {
    try {
      const result = await yahooCall(`screener(${scrId})`, () =>
        yahooFinance.screener({ scrIds: scrId, count: SCREENER_COUNT })
      );
      for (const q of result.quotes) {
        if (typeof q.symbol === "string") symbols.add(q.symbol);
      }
    } catch {
      // yahooCall already logged to ingest_errors; skip this screener for this cycle.
    }
  }

  return [...symbols];
}

/** Batched quote() call — price/volume/float-adjacent fields for every watched symbol. */
export async function enrichQuotes(symbols: string[]): Promise<DiscoveredQuote[]> {
  if (symbols.length === 0) return [];

  const quotes = await yahooCall(`quote(${symbols.length} symbols)`, () => yahooFinance.quote(symbols));
  const list = Array.isArray(quotes) ? quotes : [quotes];

  return list.map((q) => ({
    symbol: q.symbol,
    regularMarketPrice: q.regularMarketPrice ?? null,
    regularMarketChangePercent: q.regularMarketChangePercent ?? null,
    regularMarketVolume: q.regularMarketVolume ?? null,
    averageDailyVolume3Month: q.averageDailyVolume3Month ?? null,
    averageDailyVolume10Day: q.averageDailyVolume10Day ?? null,
    marketCap: q.marketCap ?? null,
    sharesOutstanding: q.sharesOutstanding ?? null,
    regularMarketTime: q.regularMarketTime ?? null,
  }));
}

export interface TickerProfile {
  floatShares: number | null;
  sector: string | null;
  industry: string | null;
}

/**
 * quote() carries neither floatShares nor sector (confirmed against
 * yahoo-finance2 v4's schema) — they live in quoteSummary's
 * defaultKeyStatistics and assetProfile modules respectively. Both modules are
 * requested in a single call so sector costs no extra request. Called
 * per-symbol, but only on a 24h cache miss (see float.ts), so in practice
 * this runs once per ticker per day, not every cycle.
 */
export async function fetchTickerProfile(symbol: string): Promise<TickerProfile> {
  try {
    const qs = await yahooCall(`quoteSummary(${symbol})`, () =>
      yahooFinance.quoteSummary(symbol, { modules: ["defaultKeyStatistics", "assetProfile"] })
    );
    return {
      floatShares: qs.defaultKeyStatistics?.floatShares ?? null,
      sector: qs.assetProfile?.sector ?? null,
      industry: qs.assetProfile?.industry ?? null,
    };
  } catch {
    return { floatShares: null, sector: null, industry: null };
  }
}

export async function fetchFloatShares(symbol: string): Promise<number | null> {
  return (await fetchTickerProfile(symbol)).floatShares;
}
