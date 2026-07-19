import "./env.js";
import { runIngestCycle } from "./ingest.js";

const snapshots = await runIngestCycle();

if (snapshots.length === 0) {
  console.log("No tickers discovered/enriched this cycle (market closed, screeners empty, or Yahoo degraded).");
  process.exit(0);
}

const rows = [...snapshots]
  .sort((a, b) => b.rv - a.rv)
  .map((s) => ({
    Sym: s.sym,
    Price: s.price != null ? `$${s.price.toFixed(2)}` : "-",
    "Chg%": s.changePct != null ? `${s.changePct.toFixed(1)}%` : "-",
    RV: `${s.rv}x`,
    "Float(M)": s.floatUnknown ? "UNKNOWN" : s.floatM != null ? s.floatM.toFixed(1) : "-",
    Excluded: s.excludeReason ?? "",
  }));

console.table(rows);
console.log(`${snapshots.length} tickers enriched, ${snapshots.filter((s) => !s.excluded).length} within float cap.`);
