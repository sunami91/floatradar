import { db } from "./db.js";
import { fetchTickerProfile } from "./yahoo.js";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * A ticker whose sector didn't resolve is retried on this shorter cadence
 * rather than being locked behind the 24h TTL. Yahoo omits assetProfile for
 * plenty of symbols (ETFs, warrants, freshly-listed tickers), so a null sector
 * must not be cached as if it were a final answer — but it also can't refetch
 * every cycle, or one unclassifiable ticker burns a quoteSummary call every
 * poll. An hour is the compromise.
 */
const SECTOR_RETRY_MS = 60 * 60 * 1000;

export interface FloatInfo {
  floatSharesM: number | null;
  marketCapM: number | null;
  unknown: boolean;
  sector: string | null;
  industry: string | null;
}

interface TickerMetaRow {
  sym: string;
  float_shares_m: number | null;
  market_cap_m: number | null;
  float_unknown: number;
  sector: string | null;
  industry: string | null;
  sector_checked_at: string | null;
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
  INSERT INTO ticker_meta (sym, float_shares_m, market_cap_m, float_unknown, sector, industry, sector_checked_at, cached_at)
  VALUES (@sym, @floatSharesM, @marketCapM, @unknown, @sector, @industry, @sectorCheckedAt, @cachedAt)
  ON CONFLICT(sym) DO UPDATE SET
    float_shares_m = excluded.float_shares_m,
    market_cap_m = excluded.market_cap_m,
    float_unknown = excluded.float_unknown,
    sector = excluded.sector,
    industry = excluded.industry,
    sector_checked_at = excluded.sector_checked_at,
    cached_at = excluded.cached_at
`);

/** Float/market-cap/sector are cached 24h since they don't move intraday. */
export async function resolveFloat(symbol: string, quoteMarketCap: number | null): Promise<FloatInfo> {
  const cached = getCached.get(symbol);
  const marketCapM = quoteMarketCap != null ? quoteMarketCap / 1e6 : (cached?.market_cap_m ?? null);

  // An entry is only a full hit if the sector question is also settled —
  // either answered, or asked recently enough that re-asking would be wasteful.
  const sectorSettled =
    cached?.sector != null ||
    (cached?.sector_checked_at != null && Date.now() - Date.parse(cached.sector_checked_at) < SECTOR_RETRY_MS);

  if (cached && sectorSettled && Date.now() - Date.parse(cached.cached_at) < CACHE_TTL_MS) {
    return {
      floatSharesM: cached.float_shares_m,
      marketCapM,
      unknown: !!cached.float_unknown,
      sector: cached.sector,
      industry: cached.industry,
    };
  }

  const profile = await fetchTickerProfile(symbol);
  let floatSharesM = profile.floatShares != null ? profile.floatShares / 1e6 : null;

  // A sector-only refetch must not discard a float we already resolved — this
  // call can run while the float half of the entry is still perfectly good.
  if (floatSharesM === null && cached?.float_shares_m != null) {
    floatSharesM = cached.float_shares_m;
  }
  let unknown = floatSharesM === null;

  if (unknown) {
    const fmp = await fetchFmpFloat(symbol);
    if (fmp?.floatSharesM != null) {
      floatSharesM = fmp.floatSharesM;
      unknown = false;
    }
  }

  // Likewise, a fetch that comes back without a sector shouldn't wipe one we
  // already knew — Yahoo returns assetProfile inconsistently for thin tickers.
  const sector = profile.sector ?? cached?.sector ?? null;
  const industry = profile.industry ?? cached?.industry ?? null;
  const now = new Date().toISOString();

  upsertMeta.run({
    sym: symbol,
    floatSharesM,
    marketCapM,
    unknown: unknown ? 1 : 0,
    sector,
    industry,
    sectorCheckedAt: now,
    cachedAt: now,
  });

  return { floatSharesM, marketCapM, unknown, sector, industry };
}
