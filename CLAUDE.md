FloatRadar — Low-Float Momentum Scanner (Free-API Edition)
What this is
A self-hosted scanner + web dashboard that discovers hot low-float US stocks and tracks
relative volume (RV) momentum over time, with price, news, and trading-halt context.
No Discord, no paid data. Sources: Yahoo Finance (unofficial, via `yahoo-finance2` npm),
Finnhub free tier (news), Nasdaq Trader halt RSS.
The dashboard design target is `scanner-dashboard.jsx` (in this repo): heat-ranked ticker
cards, the RV momentum ladder (RV readings as ascending rungs with timestamps and +Δx
deltas), timeframe price chips, ⚡1–5 volatility rating, 📰 news badge, HALT badge, a
signal stream, and a "filtered out" panel. Reproduce that design on live data.
(The 🐋 whale badge in the prototype is OUT OF SCOPE — remove it.)
Stack
Node 18+, TypeScript, pnpm workspaces: `core/` (ingest+signals+db), `server/`, `web/`.
SQLite via better-sqlite3. Express + ws. React + Vite frontend. `rss-parser` for halts.
Environment
`.env`: `FINNHUB_KEY=...` (free key from finnhub.io). No other credentials exist.
`config.json`: `{ floatCapM: 20, pollSecs: 90, haltPollSecs: 60, hotDeltaRv: 20, blazingRv: 100, alertCooldownMin: 30, tz: "Europe/London", marketTz: "America/New_York" }`
Data pipeline (core/)
1. Discovery — which tickers to watch
Every `pollSecs` during US market hours (04:00–20:00 ET to cover pre/post):
Pull Yahoo predefined screeners via yahoo-finance2 `screener()`:
`day_gainers`, `most_actives`, `small_cap_gainers` (top ~50 each, dedupe).
Union with any ticker already in today's watch set (once watched, keep polling it
until close so ladders stay continuous even if it drops off the screener).
2. Enrichment — one quote() batch per cycle
yahoo-finance2 `quote()` (batched) gives everything needed per ticker:
`regularMarketPrice`, `regularMarketChangePercent`, `regularMarketVolume`
`averageDailyVolume3Month`, `averageDailyVolume10Day`
`floatShares`, `marketCap`, `regularMarketTime`
Cache `floatShares`/`marketCap` per ticker for 24h (they don't move intraday).
If `floatShares` is null, try FMP free profile as fallback; if still unknown, mark
float UNKNOWN and show in the excluded panel as "float unverified" (do NOT hot-list it).
3. RV calculation (the core number)
Naive RV = regularMarketVolume / averageDailyVolume3Month understates early-session
momentum. Use time-adjusted RV:
`expectedVolSoFar = averageDailyVolume3Month * sessionFractionElapsed`
`rv = regularMarketVolume / max(expectedVolSoFar, 1)`
where sessionFractionElapsed uses a simple U-shaped intraday volume curve (weights per
30-min bucket, hardcoded array is fine; document it). Round to integer "x".
Store every cycle: `rv_readings(sym, rv, price, change_pct, volume, ts)`.
4. Momentum detection
Compare each ticker's consecutive rv_readings (skip unchanged):
any RV increase → track; ≥2 consecutive rises OR Δ ≥ `hotDeltaRv` → HOT;
RV crossing `blazingRv` → BLAZING.
Always express as "RV a→b (Δ+n / duration)". Ladder = today's distinct RV steps.
5. Float filter
Hard-exclude float ≥ `floatCapM` (20M) from the hot list; record excluded tickers with
reason + their RV note in the excluded panel (user wants to see what was filtered & why).
6. Volatility rating (⚡1–5)
From today's price snapshots compute % change over trailing 5m/30m/1h/day windows.
Rating = scale of max |swing| and spread across windows; float < 5M bumps +1 (cap 5).
Document the exact formula in code comments.
7. News (Finnhub, only for hot tickers)
For tickers at HOT+ (and at most once per 10 min per ticker), call Finnhub
`/company-news?symbol=X&from=today&to=today`. Attach latest headline + URL + age.
Respect free-tier limits: 60 calls/min ceiling; queue + spread calls.
8. Halts (Nasdaq RSS)
Poll `http://www.nasdaqtrader.com/rss.aspx?feed=tradehalts` every `haltPollSecs` with
rss-parser. Match symbols to watch set; store halt events (code, time, resumption).
Show HALT badge + add to signal stream. Halt on a hot ticker = signal-stream priority.
9. Heat score (0–100)
RV momentum 60% · news recency 20% · float tightness 20% (lower float ⇒ higher).
Recompute per cycle. "Hottest today" = ranked by heat, resets at 04:00 ET.
Resilience (Yahoo is unofficial — treat it as flaky)
Wrap all yahoo calls: timeout 10s, exponential backoff, circuit-break after 5
consecutive failures (pause 5 min, banner "data source degraded" on dashboard).
Never crash the loop on one bad ticker; log to `ingest_errors` table.
All parsing failures preserved with raw payload — nothing silently dropped.
Server (server/)
`GET /api/hot` (ranked list with ladders, badges, scores) · `GET /api/stream` (today's
events) · `GET /api/excluded` · `GET /api/ticker/:sym` (full day history) ·
WS `/live` pushing cycle updates. Serve built web/ statically in prod mode.
Web (web/)
Port `scanner-dashboard.jsx` to live data (remove whale UI, keep everything else).
Views: Hot List (default) · per-ticker drill-down (full ladder + events) · excluded
panel · min-RV filter. Browser notifications on HOT/BLAZING transitions with
`alertCooldownMin` dedupe. Times displayed in both ET and local (Europe/London).
Build order — each step has a gate; do not proceed until it passes
Scaffold workspaces, tsconfig, .env loading. Gate: `pnpm dev` runs empty loop.
Yahoo discovery+enrichment writing rv_readings to SQLite. Gate: run during market
hours (or against recorded fixtures) and print a table of tickers with RV & float.
Momentum + heat + volatility. Gate: unit tests on synthetic reading sequences
(rising RV → HOT/BLAZING transitions fire exactly once each).
Halts RSS + Finnhub news. Gate: halt fixture parses; news attaches to a hot ticker.
server/ API + WS. Gate: curl endpoints return live JSON.
web/ dashboard on live data. Gate: matches prototype design.
Notifications + polish.
Write fixtures (recorded API responses) for offline tests — UK evenings are after US
market close, so the test suite must run without live data.
Non-goals
No trade execution, no broker links, no predictions, no whale/CTB data, no scraping of
sites that prohibit it. Personal use, single user.