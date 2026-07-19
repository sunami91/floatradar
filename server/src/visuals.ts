import { db, sessionDateET, sessionStartIso } from "@floatradar/core";

export interface Comet {
  sym: string;
  volume: number;
  price: number | null;
  changePct: number | null;
  isHalted: boolean;
  haltedAt: string | null;
  /** Today's volume / float shares — how many times the whole float has turned over. Null if float is unknown. */
  floatRotation: number | null;
}

export interface RvPoint {
  t: string; // ISO, bucket end time
  rv: number;
}

export interface GravityBody {
  sym: string;
  /** RV sampled every 5min over the last 30min (up to 6 points, oldest first; fewer for a freshly-discovered ticker). */
  rvSeries: RvPoint[];
  price: number | null;
  changePct: number | null;
}

export interface NewsStar {
  sym: string;
  headline: string;
  url: string;
  timestamp: string;
  /** % price change in the ~5min window following the headline; null if we don't have price coverage around it. */
  priceImpact: number | null;
}

interface ReadingRow {
  rv: number;
  price: number | null;
  change_pct: number | null;
  volume: number | null;
  ts: string;
}

const selectSymbols = db.prepare<[string], { sym: string }>("SELECT sym FROM watchlist WHERE session_date = ?");
const selectReadings = db.prepare<[string, string], ReadingRow>(
  "SELECT rv, price, change_pct, volume, ts FROM rv_readings WHERE sym = ? AND ts >= ? ORDER BY ts ASC"
);
const selectLatestHalt = db.prepare<
  [string],
  { halt_at: string; resumed_at: string | null }
>("SELECT halt_at, resumed_at FROM halt_events WHERE sym = ? ORDER BY halt_at DESC LIMIT 1");
const selectFloatShares = db.prepare<[string], { float_shares_m: number | null }>(
  "SELECT float_shares_m FROM ticker_meta WHERE sym = ?"
);
const selectNews = db.prepare<
  [],
  { sym: string; headline: string; url: string; published_at: string }
>("SELECT sym, headline, url, published_at FROM news_cache WHERE headline IS NOT NULL");

/** Top 10 tickers by raw traded volume — the "comet race" field, plus halt state for the freeze/crystallize effect. */
export function getComets(now: Date = new Date()): Comet[] {
  const sessionDate = sessionDateET(now);
  const startIso = sessionStartIso(now);
  const symbols = selectSymbols.all(sessionDate).map((r) => r.sym);

  const comets: Comet[] = [];
  for (const sym of symbols) {
    const readings = selectReadings.all(sym, startIso);
    if (readings.length === 0) continue;
    const latest = readings[readings.length - 1];
    if (latest.volume == null) continue;

    const halt = selectLatestHalt.get(sym);
    const floatSharesM = selectFloatShares.get(sym)?.float_shares_m ?? null;
    comets.push({
      sym,
      volume: latest.volume,
      price: latest.price,
      changePct: latest.change_pct,
      isHalted: !!halt && !halt.resumed_at,
      haltedAt: halt && !halt.resumed_at ? halt.halt_at : null,
      floatRotation: floatSharesM != null && floatSharesM > 0 ? latest.volume / (floatSharesM * 1_000_000) : null,
    });
  }

  comets.sort((a, b) => b.volume - a.volume);
  return comets.slice(0, 10);
}

const BUCKET_MS = 5 * 60_000;
const BUCKET_COUNT = 13; // 13 x 5min steps, oldest to newest = -60m..now, last 60min

/** Buckets readings into 5-min windows ending at `now`, taking the last reading observed in each — skips buckets before the ticker had any data yet. */
function buildRvSeries(readings: ReadingRow[], now: Date): RvPoint[] {
  const nowMs = now.getTime();
  const series: RvPoint[] = [];

  for (let i = BUCKET_COUNT - 1; i >= 0; i--) {
    const bucketEnd = nowMs - i * BUCKET_MS;
    let last: ReadingRow | undefined;
    for (const r of readings) {
      if (Date.parse(r.ts) <= bucketEnd) last = r;
      else break; // readings sorted ascending — no point scanning further
    }
    if (last) series.push({ t: new Date(bucketEnd).toISOString(), rv: last.rv });
  }

  return series;
}

/** Top 10 tickers by latest RV — the "gravity well" field, each with its 5-min-bucketed RV series for the last 60min. */
export function getGravityWells(now: Date = new Date()): GravityBody[] {
  const sessionDate = sessionDateET(now);
  const startIso = sessionStartIso(now);
  const symbols = selectSymbols.all(sessionDate).map((r) => r.sym);

  const bodies: GravityBody[] = [];
  for (const sym of symbols) {
    const readings = selectReadings.all(sym, startIso);
    if (readings.length === 0) continue;

    const rvSeries = buildRvSeries(readings, now);
    if (rvSeries.length === 0) continue;

    const latest = readings[readings.length - 1];
    bodies.push({ sym, rvSeries, price: latest.price, changePct: latest.change_pct });
  }

  bodies.sort((a, b) => b.rvSeries[b.rvSeries.length - 1].rv - a.rvSeries[a.rvSeries.length - 1].rv);
  return bodies.slice(0, 10);
}

/**
 * Top 10 tickers with cached news, each paired with its one cached headline
 * (news_cache only retains the latest per symbol — a real "past week of
 * articles" history would need an append-only news_events table, which
 * doesn't exist yet) and a real computed price-impact for that headline.
 */
export function getNewsConstellation(now: Date = new Date()): NewsStar[] {
  const startIso = sessionStartIso(now);
  const rows = selectNews.all();

  const stars: NewsStar[] = [];
  for (const row of rows) {
    const readings = selectReadings.all(row.sym, startIso);
    const publishedMs = Date.parse(row.published_at);

    let priceImpact: number | null = null;
    if (readings.length > 0) {
      const before = [...readings].reverse().find((r) => Date.parse(r.ts) <= publishedMs);
      const after = readings.find((r) => Date.parse(r.ts) >= publishedMs + 5 * 60_000) ?? readings[readings.length - 1];
      if (before?.price && after?.price) {
        priceImpact = ((after.price - before.price) / before.price) * 100;
      }
    }

    stars.push({ sym: row.sym, headline: row.headline, url: row.url, timestamp: row.published_at, priceImpact });
  }

  stars.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  return stars.slice(0, 10);
}

export interface VisualsSnapshot {
  comets: Comet[];
  gravity: GravityBody[];
  news: NewsStar[];
}

export function getVisualsSnapshot(now: Date = new Date()): VisualsSnapshot {
  return { comets: getComets(now), gravity: getGravityWells(now), news: getNewsConstellation(now) };
}
