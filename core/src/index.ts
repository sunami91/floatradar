import "./env.js";
import { config } from "./config.js";
import { runIngestCycle } from "./ingest.js";

console.log(
  `[floatradar/core] starting — poll every ${config.pollSecs}s, halt poll every ${config.haltPollSecs}s (market tz ${config.marketTz})`
);

let cycle = 0;

async function tick(): Promise<void> {
  cycle += 1;
  const started = Date.now();
  try {
    const snapshots = await runIngestCycle();
    const tookMs = Date.now() - started;
    console.log(
      `[floatradar/core] cycle ${cycle} @ ${new Date().toISOString()} — ${snapshots.length} tickers enriched (${tookMs}ms)`
    );
  } catch (err) {
    console.error(`[floatradar/core] cycle ${cycle} failed`, err);
  }
}

await tick();
setInterval(tick, config.pollSecs * 1000);
