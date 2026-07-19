// One-off script to record real API responses as JSON fixtures for offline
// tests. Not part of the build — run manually with `node scripts/capture-fixtures.mjs`
// when fixtures need refreshing.
import YahooFinance from "yahoo-finance2";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.resolve(__dirname, "../fixtures");
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey"], validation: { logErrors: false } });

function write(name, data) {
  fs.writeFileSync(path.join(fixturesDir, name), JSON.stringify(data, null, 2));
  console.log(`wrote ${name}`);
}

const screenerResult = await yahooFinance.screener({ scrIds: "day_gainers", count: 10 });
write("yahoo-screener-day_gainers.json", screenerResult);

const quoteResult = await yahooFinance.quote(["AAPL", "TSLA", "KOD"]);
write("yahoo-quote.json", quoteResult);

const quoteSummaryResult = await yahooFinance.quoteSummary("AAPL", { modules: ["defaultKeyStatistics"] });
write("yahoo-quotesummary.json", quoteSummaryResult);

const finnhubKey = process.env.FINNHUB_KEY;
if (finnhubKey) {
  const today = new Date().toISOString().slice(0, 10);
  const res = await fetch(`https://finnhub.io/api/v1/company-news?symbol=NFLX&from=${today}&to=${today}&token=${finnhubKey}`);
  const articles = await res.json();
  write("finnhub-news-nflx.json", articles);
} else {
  console.warn("FINNHUB_KEY not set — skipping finnhub-news fixture");
}
