import { FINNHUB_KEY, config, fetchHaltFeed, fetchLatestNews, runIngestCycle, storeHaltEvents } from "@floatradar/core";
import { hotList } from "./view.js";

type CycleListener = () => void;
const listeners = new Set<CycleListener>();

export function onCycle(fn: CycleListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notifyListeners(): void {
  for (const fn of listeners) fn();
}

let lastHaltPollMs = 0;

async function pollHaltsIfDue(now: Date): Promise<void> {
  if (Date.now() - lastHaltPollMs < config.haltPollSecs * 1000) return;
  lastHaltPollMs = Date.now();
  try {
    const halts = await fetchHaltFeed();
    storeHaltEvents(halts, now);
  } catch {
    // fetchHaltFeed already logs to ingest_errors via the resilient wrapper.
  }
}

/** News is only fetched for tickers already at HOT+ — fetchLatestNews itself throttles per-symbol to 10min. */
async function fetchNewsForHotTickers(now: Date): Promise<void> {
  if (!FINNHUB_KEY) return;
  const hot = hotList(now).filter((t) => t.tag === "HOT" || t.tag === "BLAZING");
  for (const t of hot) {
    await fetchLatestNews(t.sym, FINNHUB_KEY);
  }
}

export async function runEngineCycle(now: Date = new Date()): Promise<void> {
  await runIngestCycle(now);
  await pollHaltsIfDue(now);
  await fetchNewsForHotTickers(now);
  notifyListeners();
}

export function startEngine(): void {
  runEngineCycle().catch((err) => console.error("[engine] cycle failed", err));
  setInterval(() => {
    runEngineCycle().catch((err) => console.error("[engine] cycle failed", err));
  }, config.pollSecs * 1000);
}
