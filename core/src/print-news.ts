import "./env.js";
import { FINNHUB_KEY } from "./env.js";
import { fetchLatestNews } from "./news.js";

// Symbol comes from argv so this can be pointed at whichever ticker is
// actually HOT right now; defaults to a liquid large-cap that reliably has
// same-day news, for demoing "news attaches to a hot ticker" outside of
// having a live HOT transition on hand.
const symbol = process.argv[2] ?? "NFLX";

if (!FINNHUB_KEY) {
  console.error("FINNHUB_KEY not set in .env — cannot fetch news.");
  process.exit(1);
}

const news = await fetchLatestNews(symbol, FINNHUB_KEY);

if (!news) {
  console.log(`No same-day news found for ${symbol}.`);
} else {
  const ageMin = Math.round((Date.now() - Date.parse(news.publishedAt)) / 60_000);
  console.log(`[${symbol}] ${news.headline}`);
  console.log(`  ${news.url}`);
  console.log(`  published ${news.publishedAt} (${ageMin}min ago)`);
}
