import type { AgentSummary, Candidate, Comet, GravityBody, NewsStar, RvPoint, VisualsSnapshot } from "./types.js";

const SYMS = ["KLRS", "GLXG", "LESL", "LVLU", "ANDG", "SION", "MMED", "ORKA", "TRVI", "VICR"];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function shuffledSyms(): string[] {
  return [...SYMS].sort(() => Math.random() - 0.5);
}

function randomComets(): Comet[] {
  const syms = shuffledSyms();
  const haltedIdx = Math.random() < 0.6 ? Math.floor(Math.random() * 4) : -1;

  return syms.map((sym, i) => {
    const isHalted = i === haltedIdx;
    const haltedMinAgo = isHalted ? Math.floor(randRange(0, 240)) : 0;
    return {
      sym,
      volume: Math.round(randRange(2_000_000, 220_000_000) / (i + 1)),
      price: Number(randRange(1, 60).toFixed(2)),
      changePct: Number(randRange(-15, 40).toFixed(2)),
      isHalted,
      haltedAt: isHalted ? new Date(Date.now() - haltedMinAgo * 60_000).toISOString() : null,
      floatRotation: Number(randRange(0.2, 4).toFixed(1)),
    };
  });
}

/** 13 points, 5min apart (-60m..now), a random walk — mirrors the shape of real RV data (can climb, dip, spike). */
function randomRvSeries(): RvPoint[] {
  const points: RvPoint[] = [];
  let rv = Math.round(randRange(1, 15));
  for (let i = 12; i >= 0; i--) {
    rv = Math.max(1, Math.round(rv + (Math.random() - 0.4) * randRange(5, 60)));
    points.push({ t: new Date(Date.now() - i * 5 * 60_000).toISOString(), rv });
  }
  return points;
}

function randomGravity(): GravityBody[] {
  return shuffledSyms().map((sym) => ({
    sym,
    rvSeries: randomRvSeries(),
    price: Number(randRange(1, 60).toFixed(2)),
    changePct: Number(randRange(-15, 40).toFixed(2)),
  }));
}

const HEADLINES = [
  "reports positive Phase 2 data",
  "announces $50M offering",
  "beats on revenue, guides higher",
  "receives FDA fast-track designation",
  "signs distribution deal",
  "CEO buys 100K shares on open market",
  "short-interest report shows 40% of float",
  "upgraded to Buy at boutique research desk",
];

function randomNews(): NewsStar[] {
  // Fewer distinct tickers than total articles so several get 2-3 dots each,
  // demonstrating the multi-article-per-star case real data can't show yet.
  const syms = shuffledSyms().slice(0, 6);
  const totalCount = Math.floor(randRange(9, 16));
  const stars: NewsStar[] = [];

  for (let i = 0; i < totalCount; i++) {
    const sym = pick(syms);
    const minutesAgo = Math.floor(randRange(2, 7 * 24 * 60));
    const priceImpact = Math.random() < 0.7 ? Number(randRange(-8, 45).toFixed(1)) : null;
    stars.push({
      sym,
      headline: `${sym} ${pick(HEADLINES)}`,
      url: "#",
      timestamp: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
      priceImpact,
    });
  }

  return stars;
}

export function generateDummyVisuals(): VisualsSnapshot {
  return { comets: randomComets(), gravity: randomGravity(), news: randomNews() };
}

const AGENT_DEFS: Omit<AgentSummary, "flagged" | "lastRunAt">[] = [
  { id: "rv-surge", name: "RV Surge Tracker", category: "Momentum", description: "Ranks tickers by net RV climb.", status: "online" },
  { id: "news-watch", name: "News Watcher", category: "Catalyst", description: "Latest headlines.", status: "online" },
  { id: "halt-tracker", name: "Halt Tracker", category: "Risk", description: "Nasdaq halts.", status: "online" },
  { id: "volume-tracker", name: "Volume Tracker", category: "Activity", description: "Most active by volume.", status: "online" },
];

export function generateDummyAgentsAndCandidates(): { agents: AgentSummary[]; candidates: Candidate[] } {
  const syms = shuffledSyms();
  const now = new Date().toISOString();

  const agents: AgentSummary[] = AGENT_DEFS.map((def) => ({
    ...def,
    lastRunAt: now,
    flagged: syms.slice(0, Math.floor(randRange(3, 8))).map((sym) => ({ sym, metric: `${Math.round(randRange(1, 100))}x` })),
  }));

  const candidates: Candidate[] = syms.slice(0, 6).map((sym) => {
    const contributingAgents = AGENT_DEFS.filter(() => Math.random() < 0.55).map((a) => a.id);
    if (contributingAgents.length === 0) contributingAgents.push(pick(AGENT_DEFS).id);
    return {
      sym,
      score: Math.round(randRange(20, 99)),
      price: Number(randRange(1, 60).toFixed(2)),
      changePct: Number(randRange(-10, 45).toFixed(1)),
      contributingAgents,
      reason: "simulated signal overlap",
    };
  });

  candidates.sort((a, b) => b.score - a.score);
  return { agents, candidates };
}
