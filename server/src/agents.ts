import { FINNHUB_KEY, buildLadder, db, sessionDateET, sessionStartIso } from "@floatradar/core";

export type AgentId = "rv-surge" | "news-watch" | "halt-tracker" | "volume-tracker";
export type AgentStatus = "online" | "idle";

export interface AgentFlag {
  sym: string;
  metric: string; // human-readable value driving this agent's ranking, e.g. "Δ+88x" or "8min ago"
}

export interface AgentSummary {
  id: AgentId;
  name: string;
  category: string;
  description: string;
  status: AgentStatus;
  lastRunAt: string | null;
  flagged: AgentFlag[];
}

interface ReadingRow {
  rv: number;
  price: number | null;
  volume: number | null;
  ts: string;
}

const selectSymbols = db.prepare<[string], { sym: string }>("SELECT sym FROM watchlist WHERE session_date = ?");
const selectReadings = db.prepare<[string, string], ReadingRow>(
  "SELECT rv, price, volume, ts FROM rv_readings WHERE sym = ? AND ts >= ? ORDER BY ts ASC"
);
const selectRecentNews = db.prepare<[], { sym: string; headline: string; url: string; published_at: string }>(
  "SELECT sym, headline, url, published_at FROM news_cache WHERE headline IS NOT NULL ORDER BY published_at DESC LIMIT 10"
);
const selectTodayHalts = db.prepare<
  [string],
  { sym: string; reason_code: string; halt_at: string; resumed_at: string | null }
>("SELECT sym, reason_code, halt_at, resumed_at FROM halt_events WHERE halt_at >= ? ORDER BY halt_at DESC");

function minutesAgo(iso: string, now: Date): number {
  return Math.round((now.getTime() - Date.parse(iso)) / 60_000);
}

/** Agent 1 — ranks tickers by net RV climb since their first reading today (fast or gradual surges alike). */
function runRvSurgeAgent(now: Date): AgentSummary {
  const sessionDate = sessionDateET(now);
  const startIso = sessionStartIso(now);
  const symbols = selectSymbols.all(sessionDate).map((r) => r.sym);

  let lastRunAt: string | null = null;
  const surges: { sym: string; delta: number; from: number; to: number }[] = [];

  for (const sym of symbols) {
    const readings = selectReadings.all(sym, startIso);
    if (readings.length === 0) continue;
    if (!lastRunAt || readings[readings.length - 1].ts > lastRunAt) lastRunAt = readings[readings.length - 1].ts;

    const ladder = buildLadder(readings.map((r) => ({ rv: r.rv, ts: r.ts })));
    const delta = ladder[ladder.length - 1].rv - ladder[0].rv;
    if (delta > 0) surges.push({ sym, delta, from: ladder[0].rv, to: ladder[ladder.length - 1].rv });
  }

  surges.sort((a, b) => b.delta - a.delta);
  const top = surges.slice(0, 10);

  return {
    id: "rv-surge",
    name: "RV Surge Tracker",
    category: "Momentum",
    description: "Ranks tickers by net relative-volume climb since their first reading today — catches both sudden spikes and gradual builds.",
    status: symbols.length > 0 ? "online" : "idle",
    lastRunAt,
    flagged: top.map((s) => ({ sym: s.sym, metric: `${s.from}x→${s.to}x (Δ+${s.delta}x)` })),
  };
}

/** Agent 2 — surfaces the most recent headlines across every ticker news has been fetched for. */
function runNewsWatchAgent(now: Date): AgentSummary {
  const rows = selectRecentNews.all();
  const lastRunAt = rows.length > 0 ? rows[0].published_at : null;

  return {
    id: "news-watch",
    name: "News Watcher",
    category: "Catalyst",
    description: "Latest headlines across every ticker that's crossed HOT — only fetched for hot+ tickers, per Finnhub free-tier limits.",
    status: FINNHUB_KEY ? "online" : "idle",
    lastRunAt,
    flagged: rows.map((r) => ({ sym: r.sym, metric: `${minutesAgo(r.published_at, now)}min ago` })),
  };
}

/** Agent 3 — tracks currently-halted tickers and recent resumptions (resume momentum often precedes continuation). */
function runHaltTrackerAgent(now: Date): AgentSummary {
  const startIso = sessionStartIso(now);
  const rows = selectTodayHalts.all(startIso);
  const lastRunAt = rows.length > 0 ? rows[0].halt_at : null;

  const flagged = rows.slice(0, 10).map((r) => ({
    sym: r.sym,
    metric: r.resumed_at ? `resumed ${minutesAgo(r.resumed_at, now)}min ago (${r.reason_code})` : `HALTED (${r.reason_code})`,
  }));

  return {
    id: "halt-tracker",
    name: "Halt Tracker",
    category: "Risk",
    description: "Nasdaq trading-halt feed — flags currently-halted tickers and tracks resumptions for continuation setups.",
    status: "online",
    lastRunAt,
    flagged,
  };
}

/** Agent 4 — ranks tickers by raw traded volume right now (today's most-active names). */
function runVolumeTrackerAgent(now: Date): AgentSummary {
  const sessionDate = sessionDateET(now);
  const startIso = sessionStartIso(now);
  const symbols = selectSymbols.all(sessionDate).map((r) => r.sym);

  let lastRunAt: string | null = null;
  const byVolume: { sym: string; volume: number }[] = [];

  for (const sym of symbols) {
    const readings = selectReadings.all(sym, startIso);
    if (readings.length === 0) continue;
    const latest = readings[readings.length - 1];
    if (!lastRunAt || latest.ts > lastRunAt) lastRunAt = latest.ts;
    if (latest.volume != null) byVolume.push({ sym, volume: latest.volume });
  }

  byVolume.sort((a, b) => b.volume - a.volume);
  const top = byVolume.slice(0, 10);

  return {
    id: "volume-tracker",
    name: "Volume Tracker",
    category: "Activity",
    description: "Ranks today's watch list by raw traded volume — the market's current most-active names.",
    status: symbols.length > 0 ? "online" : "idle",
    lastRunAt,
    flagged: top.map((t) => ({ sym: t.sym, metric: `${(t.volume / 1e6).toFixed(1)}M vol` })),
  };
}

export function runAgents(now: Date = new Date()): AgentSummary[] {
  return [runRvSurgeAgent(now), runNewsWatchAgent(now), runHaltTrackerAgent(now), runVolumeTrackerAgent(now)];
}

export function getAgent(id: AgentId, now: Date = new Date()): AgentSummary | null {
  return runAgents(now).find((a) => a.id === id) ?? null;
}
