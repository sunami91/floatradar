export interface RvRung {
  t: string; // ISO
  rv: number;
}

export interface PriceChangeWindows {
  m5: number;
  m30: number;
  h1: number;
  day: number;
}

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
  rvLadder: RvRung[];
  news: { headline: string; url: string; ageMin: number } | null;
  excluded: boolean;
  excludeReason: string | null;
  priceChangeWindows: PriceChangeWindows;
}

export type AgentId = "rv-surge" | "news-watch" | "halt-tracker" | "volume-tracker";

export interface AgentFlag {
  sym: string;
  metric: string;
}

export interface AgentSummary {
  id: AgentId;
  name: string;
  category: string;
  description: string;
  status: "online" | "idle";
  lastRunAt: string | null;
  flagged: AgentFlag[];
}

export interface Candidate {
  sym: string;
  score: number;
  price: number | null;
  changePct: number | null;
  contributingAgents: AgentId[];
  reason: string;
}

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
  t: string;
  rv: number;
}

export interface GravityBody {
  sym: string;
  rvSeries: RvPoint[];
  price: number | null;
  changePct: number | null;
}

export interface NewsStar {
  sym: string;
  headline: string;
  url: string;
  timestamp: string;
  priceImpact: number | null;
}

export interface VisualsSnapshot {
  comets: Comet[];
  gravity: GravityBody[];
  news: NewsStar[];
}

/** Mirrors server/src/galaxy.ts — the sector-grouped star map. */
export interface NewsMoon {
  headline: string;
  url: string;
  timestamp: string;
  ageMin: number;
}

export interface Star {
  sym: string;
  price: number | null;
  changePct: number | null;
  rv: number;
  heat: number;
  floatM: number | null;
  floatUnknown: boolean;
  tag: "BLAZING" | "HOT" | "WATCHING";
  volatility: number;
  halted: boolean;
  excluded: boolean;
  excludeReason: string | null;
  moons: NewsMoon[];
}

export interface StarSystem {
  sector: string;
  stars: Star[];
  totalHeat: number;
  peakHeat: number;
  hotCount: number;
  blazingCount: number;
}

export interface GalaxySnapshot {
  systems: StarSystem[];
  generatedAt: string;
  unclassified: number;
}

export interface Snapshot {
  hot: TickerView[];
  agents: AgentSummary[];
  candidates: Candidate[];
  visuals: VisualsSnapshot;
}

export interface LiveMessage {
  type: "snapshot";
  data: Snapshot;
}

export interface PublicConfig {
  floatCapM: number;
  hotDeltaRv: number;
  blazingRv: number;
  alertCooldownMin: number;
  pollSecs: number;
}
