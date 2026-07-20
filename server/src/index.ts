import express from "express";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { FINNHUB_KEY, addWatchedTicker, config } from "@floatradar/core";
import { getAgent, runAgents, type AgentId } from "./agents.js";
import { computeCandidates } from "./candidates.js";
import { onCycle, startEngine } from "./engine.js";
import { buildSignalStream, excludedList, hotList, tickerView } from "./view.js";
import { getVisualsSnapshot } from "./visuals.js";
import { getGalaxySnapshot } from "./galaxy.js";

if (!FINNHUB_KEY) {
  console.warn("[server] FINNHUB_KEY not set — news enrichment disabled");
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(express.json());
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/live" });

const VALID_AGENT_IDS: AgentId[] = ["rv-surge", "news-watch", "halt-tracker", "volume-tracker"];

app.get("/api/config", (_req, res) => {
  res.json({
    floatCapM: config.floatCapM,
    hotDeltaRv: config.hotDeltaRv,
    blazingRv: config.blazingRv,
    alertCooldownMin: config.alertCooldownMin,
    pollSecs: config.pollSecs,
  });
});

app.get("/api/hot", (_req, res) => {
  res.json(hotList());
});

app.get("/api/excluded", (_req, res) => {
  res.json(excludedList());
});

app.get("/api/stream", (_req, res) => {
  res.json(buildSignalStream());
});

app.get("/api/ticker/:sym", (req, res) => {
  const view = tickerView(req.params.sym.toUpperCase());
  if (!view) {
    res.status(404).json({ error: `no data for ${req.params.sym.toUpperCase()} today` });
    return;
  }
  res.json(view);
});

app.get("/api/agents", (_req, res) => {
  res.json(runAgents());
});

app.get("/api/agents/:id", (req, res) => {
  const id = req.params.id as AgentId;
  if (!VALID_AGENT_IDS.includes(id)) {
    res.status(404).json({ error: `no such agent: ${req.params.id}` });
    return;
  }
  res.json(getAgent(id));
});

app.get("/api/candidates", (_req, res) => {
  res.json(computeCandidates());
});

app.get("/api/visuals", (_req, res) => {
  res.json(getVisualsSnapshot());
});

app.get("/api/galaxy", (_req, res) => {
  res.json(getGalaxySnapshot());
});

/** Manually add a ticker to today's watch set; it lands in its sector's system. */
app.post("/api/watch", async (req, res) => {
  const symbol = typeof req.body?.symbol === "string" ? req.body.symbol : "";
  if (!symbol) {
    res.status(400).json({ ok: false, reason: "symbol required" });
    return;
  }
  try {
    const result = await addWatchedTicker(symbol);
    res.status(result.ok ? 200 : 422).json(result);
  } catch (err) {
    res.status(500).json({ ok: false, reason: err instanceof Error ? err.message : "add failed" });
  }
});

// Serve the built dashboard statically once web/ has a production build (step 6+).
const webDist = path.resolve(__dirname, "../../web/dist");
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get("*", (_req, res) => res.sendFile(path.join(webDist, "index.html")));
}

function snapshotPayload() {
  return JSON.stringify({
    type: "snapshot",
    data: { hot: hotList(), agents: runAgents(), candidates: computeCandidates(), visuals: getVisualsSnapshot() },
  });
}

wss.on("connection", (ws) => {
  ws.send(snapshotPayload());
});

onCycle(() => {
  const payload = snapshotPayload();
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) client.send(payload);
  }
});

const PORT = Number(process.env.PORT ?? 4310);
server.listen(PORT, () => {
  console.log(`[floatradar/server] listening on http://localhost:${PORT}`);
  startEngine();
});
