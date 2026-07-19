import {
  buildLadder,
  computeHeatScore,
  config,
  db,
  detectMomentum,
  getLatestHaltForSymbol,
  sessionDateET,
  sessionStartIso,
  volatilityRating,
  type PriceChangeWindows,
} from "@floatradar/core";

export interface TickerView {
  sym: string;
  rank: number;
  price: number | null;
  changePct: number | null;
  floatM: number | null;
  floatUnknown: boolean;
  marketCapM: number | null;
  tag: "BLAZING" | "HOT" | "WATCHING";
  heat: number;
  volatility: number;
  halted: boolean;
  rvLadder: { t: string; rv: number }[];
  news: { headline: string; url: string; ageMin: number } | null;
  excluded: boolean;
  excludeReason: string | null;
  priceChangeWindows: PriceChangeWindows;
}

export interface StreamEvent {
  ts: string;
  sym: string;
  kind: "rv" | "halt" | "news";
  text: string;
}

interface ReadingRow {
  rv: number;
  price: number | null;
  change_pct: number | null;
  volume: number | null;
  ts: string;
}
interface MetaRow {
  float_shares_m: number | null;
  market_cap_m: number | null;
  float_unknown: number;
}
interface NewsRow {
  headline: string | null;
  url: string | null;
  published_at: string | null;
}

const selectSymbols = db.prepare<[string], { sym: string }>("SELECT sym FROM watchlist WHERE session_date = ?");
const selectReadings = db.prepare<[string, string], ReadingRow>(
  "SELECT rv, price, change_pct, volume, ts FROM rv_readings WHERE sym = ? AND ts >= ? ORDER BY ts ASC"
);
const selectMeta = db.prepare<[string], MetaRow>("SELECT float_shares_m, market_cap_m, float_unknown FROM ticker_meta WHERE sym = ?");
const selectNews = db.prepare<[string], NewsRow>("SELECT headline, url, published_at FROM news_cache WHERE sym = ?");

function classifyTag(ladder: { rv: number; ts: string }[]): "BLAZING" | "HOT" | "WATCHING" {
  const transitions = detectMomentum(ladder, { hotDeltaRv: config.hotDeltaRv, blazingRv: config.blazingRv });
  if (transitions.some((t) => t.type === "BLAZING")) return "BLAZING";
  if (transitions.some((t) => t.type === "HOT")) return "HOT";
  return "WATCHING";
}

/** m5/m30/h1 are derived from our own stored price snapshots; day reuses Yahoo's regularMarketChangePercent directly. */
function computeChangeWindows(readings: ReadingRow[], latestChangePct: number | null, now: Date): PriceChangeWindows {
  const latestPrice = readings[readings.length - 1]?.price ?? null;

  function pctChangeSince(windowMs: number): number {
    if (latestPrice == null) return 0;
    const targetTs = now.getTime() - windowMs;
    let candidate = readings[0];
    for (const r of readings) {
      if (Date.parse(r.ts) <= targetTs) candidate = r;
      else break;
    }
    if (!candidate?.price) return 0;
    return ((latestPrice - candidate.price) / candidate.price) * 100;
  }

  return {
    m5: pctChangeSince(5 * 60_000),
    m30: pctChangeSince(30 * 60_000),
    h1: pctChangeSince(60 * 60_000),
    day: latestChangePct ?? 0,
  };
}

export function buildTickerViews(now: Date = new Date()): TickerView[] {
  const sessionDate = sessionDateET(now);
  const startIso = sessionStartIso(now);
  const symbols = selectSymbols.all(sessionDate).map((r) => r.sym);

  const unranked: Omit<TickerView, "rank">[] = [];

  for (const sym of symbols) {
    const readings = selectReadings.all(sym, startIso);
    if (readings.length === 0) continue;

    const latest = readings[readings.length - 1];
    const ladder = buildLadder(readings.map((r) => ({ rv: r.rv, ts: r.ts })));
    const tag = classifyTag(ladder);

    const meta = selectMeta.get(sym);
    const floatM = meta?.float_shares_m ?? null;
    const floatUnknown = !!meta?.float_unknown;
    const marketCapM = meta?.market_cap_m ?? null;

    let excluded = false;
    let excludeReason: string | null = null;
    if (floatUnknown) {
      excluded = true;
      excludeReason = "float unverified";
    } else if ((floatM ?? Infinity) >= config.floatCapM) {
      excluded = true;
      excludeReason = `float ${floatM?.toFixed(1)}M > ${config.floatCapM}M cap`;
    }

    const halt = getLatestHaltForSymbol(sym);
    const halted = !!halt && !halt.resumed_at;

    const newsRow = selectNews.get(sym);
    const news =
      newsRow?.headline && newsRow.url && newsRow.published_at
        ? { headline: newsRow.headline, url: newsRow.url, ageMin: Math.round((now.getTime() - Date.parse(newsRow.published_at)) / 60_000) }
        : null;

    const changeWindows = computeChangeWindows(readings, latest.change_pct, now);
    const volatility = volatilityRating(changeWindows, floatM);
    const heat = computeHeatScore(
      { rv: latest.rv, floatM, newsAgeMinutes: news?.ageMin ?? null },
      { blazingRv: config.blazingRv, floatCapM: config.floatCapM }
    );

    unranked.push({
      sym,
      price: latest.price,
      changePct: latest.change_pct,
      floatM,
      floatUnknown,
      marketCapM,
      tag,
      heat,
      volatility,
      halted,
      rvLadder: ladder.map((l) => ({ t: l.ts, rv: l.rv })),
      news,
      excluded,
      excludeReason,
      priceChangeWindows: changeWindows,
    });
  }

  unranked.sort((a, b) => b.heat - a.heat);
  return unranked.map((v, i) => ({ ...v, rank: i + 1 }));
}

export function hotList(now: Date = new Date()): TickerView[] {
  return buildTickerViews(now).filter((v) => !v.excluded);
}

export function excludedList(now: Date = new Date()) {
  return buildTickerViews(now)
    .filter((v) => v.excluded)
    .map((v) => ({ sym: v.sym, reason: v.excludeReason, rv: v.rvLadder[v.rvLadder.length - 1]?.rv ?? 0 }));
}

export function tickerView(sym: string, now: Date = new Date()): TickerView | null {
  return buildTickerViews(now).find((v) => v.sym === sym) ?? null;
}

export function buildSignalStream(now: Date = new Date()): StreamEvent[] {
  const sessionDate = sessionDateET(now);
  const startIso = sessionStartIso(now);
  const symbols = selectSymbols.all(sessionDate).map((r) => r.sym);
  const events: StreamEvent[] = [];

  for (const sym of symbols) {
    const readings = selectReadings.all(sym, startIso);
    if (readings.length === 0) continue;

    const ladder = buildLadder(readings.map((r) => ({ rv: r.rv, ts: r.ts })));
    const transitions = detectMomentum(ladder, { hotDeltaRv: config.hotDeltaRv, blazingRv: config.blazingRv });
    for (const t of transitions) {
      events.push({ ts: t.atTs, sym, kind: "rv", text: t.label });
    }

    const halt = getLatestHaltForSymbol(sym);
    if (halt) {
      events.push({
        ts: halt.resumed_at ?? halt.halt_at,
        sym,
        kind: "halt",
        text: halt.resumed_at ? `Resumed after halt (${halt.reason_code})` : `HALTED (${halt.reason_code})`,
      });
    }

    const newsRow = selectNews.get(sym);
    if (newsRow?.headline && newsRow.published_at) {
      events.push({ ts: newsRow.published_at, sym, kind: "news", text: newsRow.headline });
    }
  }

  events.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
  return events;
}
