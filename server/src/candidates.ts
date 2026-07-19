import type { AgentId } from "./agents.js";
import { runAgents } from "./agents.js";
import { buildTickerViews } from "./view.js";

export interface Candidate {
  sym: string;
  score: number; // 0-100, clamped
  price: number | null;
  changePct: number | null;
  contributingAgents: AgentId[];
  reason: string;
}

const RESUME_MOMENTUM_WINDOW_MIN = 30;
const NEWS_FRESH_WINDOW_MIN = 60;

/**
 * Deterministic composite score: starts from the ticker's existing heat
 * (RV level 60% + news recency 20% + float tightness 20%, from core/heat.ts)
 * and adds fixed bonuses when other agents independently flag the same
 * ticker — this is the "agents talking to each other" step. No LLM calls;
 * every point traces back to a real number already in the DB.
 */
export function computeCandidates(now: Date = new Date()): Candidate[] {
  const views = buildTickerViews(now);
  const agents = runAgents(now);

  const rvSurgeAgent = agents.find((a) => a.id === "rv-surge")!;
  const newsAgent = agents.find((a) => a.id === "news-watch")!;
  const haltAgent = agents.find((a) => a.id === "halt-tracker")!;
  const volumeAgent = agents.find((a) => a.id === "volume-tracker")!;

  const rvSurgeMap = new Map(rvSurgeAgent.flagged.map((f, i) => [f.sym, { rank: i + 1, metric: f.metric }]));
  const volumeMap = new Map(volumeAgent.flagged.map((f, i) => [f.sym, { rank: i + 1, metric: f.metric }]));
  const resumedMap = new Map(
    haltAgent.flagged
      .filter((f) => f.metric.startsWith("resumed"))
      .map((f) => {
        const minutesMatch = f.metric.match(/resumed (\d+)min ago/);
        return [f.sym, { minutesAgo: minutesMatch ? Number(minutesMatch[1]) : Infinity, metric: f.metric }] as const;
      })
      .filter(([, v]) => v.minutesAgo <= RESUME_MOMENTUM_WINDOW_MIN)
  );
  const currentlyHaltedSyms = new Set(haltAgent.flagged.filter((f) => f.metric.startsWith("HALTED")).map((f) => f.sym));
  const newsMap = new Map(
    newsAgent.flagged
      .map((f) => {
        const ageMatch = f.metric.match(/(\d+)min ago/);
        return [f.sym, { ageMin: ageMatch ? Number(ageMatch[1]) : Infinity, metric: f.metric }] as const;
      })
      .filter(([, v]) => v.ageMin <= NEWS_FRESH_WINDOW_MIN)
  );

  const candidates: Candidate[] = [];

  for (const view of views) {
    if (view.excluded || currentlyHaltedSyms.has(view.sym)) continue; // can't gap up while filtered out or not trading

    const contributingAgents: AgentId[] = [];
    const reasonParts: string[] = [];
    let bonus = 0;

    const surge = rvSurgeMap.get(view.sym);
    if (surge) {
      contributingAgents.push("rv-surge");
      reasonParts.push(`RV ${surge.metric}`);
      bonus += Math.max(0, 11 - surge.rank); // rank 1 -> +10, rank 10 -> +1
    }

    const news = newsMap.get(view.sym);
    if (news) {
      contributingAgents.push("news-watch");
      reasonParts.push(`fresh news ${news.metric}`);
      bonus += 10;
    }

    const resumed = resumedMap.get(view.sym);
    if (resumed) {
      contributingAgents.push("halt-tracker");
      reasonParts.push(resumed.metric);
      bonus += 15;
    }

    const volume = volumeMap.get(view.sym);
    if (volume) {
      contributingAgents.push("volume-tracker");
      reasonParts.push(volume.metric);
      bonus += Math.max(0, 11 - volume.rank);
    }

    if (contributingAgents.length === 0) continue; // no agent independently flagged this ticker

    const score = Math.min(100, Math.round(view.heat + bonus));

    candidates.push({
      sym: view.sym,
      score,
      price: view.price,
      changePct: view.changePct,
      contributingAgents,
      reason: reasonParts.join(" · "),
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}
