import { db } from "./db.js";
import { fetchFloatShares } from "./yahoo.js";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export interface FloatInfo {
  floatSharesM: number | null;
  marketCapM: number | null;
  unknown: boolean;
}

interface TickerMetaRow {
  sym: string;
  float_shares_m: number | null;
  market_cap_m: number | null;
  float_unknown: number;
  cached_at: string;
}

/**
 * No FMP_KEY is configured in this project's .env (only FINNHUB_KEY exists —
 * see CLAUDE.md). This hook exists so a free FMP profile key can be dropped
 * in later without code changes; until then it's a no-op and float falls
 * through to UNKNOWN.
 */
async function fetchFmpFloat(symbol: string): Promise<{ floatSharesM: number | null; marketCapM: number | null } | null> {
  const key = process.env.FMP_KEY;
  if (!key) return null;

  try {
    const res = await fetch(`https://financialmodelingprep.com/api/v3/profile/${symbol}?apikey=${key}`);
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{ floatShares?: number; mktCap?: number }>;
    const profile = data[0];
    if (!profile) return null;
    return {
      floatSharesM: typeof profile.floatShares === "number" ? profile.floatShares / 1e6 : null,
      marketCapM: typeof profile.mktCap === "number" ? profile.mktCap / 1e6 : null,
    };
  } catch {
    return null;
  }
}

const getCached = db.prepare<[string], TickerMetaRow>("SELECT * FROM ticker_meta WHERE sym = ?");
const upsertMeta = db.prepare(`
  INSERT INTO ticker_meta (sym, float_shares_m, market_cap_m, float_unknown, cached_at)
  VALUES (@sym, @floatSharesM, @marketCapM, @unknown, @cachedAt)
  ON CONFLICT(sym) DO UPDATE SET
    float_shares_m = excluded.float_shares_m,
    market_cap_m = excluded.market_cap_m,
    float_unknown = excluded.float_unknown,
    cached_at = excluded.cached_at
`);

/** Float/market-cap are cached 24h since they don't move intraday. */
export async function resolveFloat(symbol: string, quoteMarketCap: number | null): Promise<FloatInfo> {
  const cached = getCached.get(symbol);
  const marketCapM = quoteMarketCap != null ? quoteMarketCap / 1e6 : (cached?.market_cap_m ?? null);

  if (cached && Date.now() - Date.parse(cached.cached_at) < CACHE_TTL_MS) {
    return { floatSharesM: cached.float_shares_m, marketCapM, unknown: !!cached.float_unknown };
  }

  let floatSharesM = await fetchFloatShares(symbol).then((v) => (v != null ? v / 1e6 : null));
  let unknown = floatSharesM === null;

  if (unknown) {
    const fmp = await fetchFmpFloat(symbol);
    if (fmp?.floatSharesM != null) {
      floatSharesM = fmp.floatSharesM;
      unknown = false;
    }
  }

  upsertMeta.run({
    sym: symbol,
    floatSharesM,
    marketCapM,
    unknown: unknown ? 1 : 0,
    cachedAt: new Date().toISOString(),
  });

  return { floatSharesM, marketCapM, unknown };
}
