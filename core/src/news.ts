import { db } from "./db.js";
import { logIngestError } from "./resilient.js";

const FINNHUB_BASE = "https://finnhub.io/api/v1";
const NEWS_THROTTLE_MS = 10 * 60_000; // at most once per 10 min per ticker
const RATE_LIMIT_PER_MIN = 60;

export interface NewsItem {
  headline: string;
  url: string;
  publishedAt: string; // ISO
}

export interface FinnhubArticle {
  headline: string;
  url: string;
  datetime: number; // unix seconds
}

/** Picks the most recent article and maps it to a NewsItem, or null if there are none. */
export function selectLatestArticle(articles: FinnhubArticle[]): NewsItem | null {
  if (articles.length === 0) return null;
  const latest = articles.reduce((a, b) => (a.datetime > b.datetime ? a : b));
  return { headline: latest.headline, url: latest.url, publishedAt: new Date(latest.datetime * 1000).toISOString() };
}

interface NewsCacheRow {
  sym: string;
  headline: string | null;
  url: string | null;
  published_at: string | null;
  fetched_at: string;
}

// In-process call-timestamp window — queues/spreads calls to stay under
// Finnhub's free-tier 60-calls/min ceiling across all symbols.
const callTimestamps: number[] = [];

async function throttleForRateLimit(): Promise<void> {
  const now = Date.now();
  while (callTimestamps.length > 0 && now - callTimestamps[0] >= 60_000) {
    callTimestamps.shift();
  }
  if (callTimestamps.length >= RATE_LIMIT_PER_MIN) {
    const waitMs = 60_000 - (now - callTimestamps[0]) + 50;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return throttleForRateLimit();
  }
  callTimestamps.push(Date.now());
}

const getCache = db.prepare<[string], NewsCacheRow>("SELECT * FROM news_cache WHERE sym = ?");
const upsertCache = db.prepare(`
  INSERT INTO news_cache (sym, headline, url, published_at, fetched_at)
  VALUES (@sym, @headline, @url, @publishedAt, @fetchedAt)
  ON CONFLICT(sym) DO UPDATE SET headline=excluded.headline, url=excluded.url,
    published_at=excluded.published_at, fetched_at=excluded.fetched_at
`);

function rowToItem(row: NewsCacheRow | undefined): NewsItem | null {
  if (!row || !row.headline || !row.url || !row.published_at) return null;
  return { headline: row.headline, url: row.url, publishedAt: row.published_at };
}

/**
 * Latest headline for a HOT+ ticker, DB-cached per symbol for
 * NEWS_THROTTLE_MS (10min) so a ticker that stays hot across many ingest
 * cycles doesn't re-hit Finnhub every cycle. Only call this for tickers at
 * HOT+ — the caller (ingest orchestration) is responsible for that gate.
 */
export async function fetchLatestNews(symbol: string, finnhubKey: string): Promise<NewsItem | null> {
  if (!finnhubKey) return null;

  const cached = getCache.get(symbol);
  if (cached && Date.now() - Date.parse(cached.fetched_at) < NEWS_THROTTLE_MS) {
    return rowToItem(cached);
  }

  await throttleForRateLimit();

  const today = new Date().toISOString().slice(0, 10);
  const url = `${FINNHUB_BASE}/company-news?symbol=${encodeURIComponent(symbol)}&from=${today}&to=${today}&token=${finnhubKey}`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`finnhub HTTP ${res.status}`);
    const articles = (await res.json()) as FinnhubArticle[];
    const item = selectLatestArticle(articles);

    upsertCache.run({
      sym: symbol,
      headline: item?.headline ?? null,
      url: item?.url ?? null,
      publishedAt: item?.publishedAt ?? null,
      fetchedAt: new Date().toISOString(),
    });

    return item;
  } catch (err) {
    logIngestError("finnhub company-news failed", symbol, err);
    return rowToItem(cached); // stale-if-error rather than nothing
  }
}
