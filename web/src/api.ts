import type { AgentId, AgentSummary, Candidate, LiveMessage, PublicConfig, TickerView, VisualsSnapshot } from "./types.js";

export async function fetchConfig(): Promise<PublicConfig> {
  const res = await fetch("/api/config");
  if (!res.ok) throw new Error(`GET /api/config ${res.status}`);
  return res.json();
}

export async function fetchHotList(): Promise<TickerView[]> {
  const res = await fetch("/api/hot");
  if (!res.ok) throw new Error(`GET /api/hot ${res.status}`);
  return res.json();
}

export async function fetchAgents(): Promise<AgentSummary[]> {
  const res = await fetch("/api/agents");
  if (!res.ok) throw new Error(`GET /api/agents ${res.status}`);
  return res.json();
}

export async function fetchAgent(id: AgentId): Promise<AgentSummary | null> {
  const res = await fetch(`/api/agents/${id}`);
  if (!res.ok) return null;
  return res.json();
}

export async function fetchCandidates(): Promise<Candidate[]> {
  const res = await fetch("/api/candidates");
  if (!res.ok) throw new Error(`GET /api/candidates ${res.status}`);
  return res.json();
}

export async function fetchVisuals(): Promise<VisualsSnapshot> {
  const res = await fetch("/api/visuals");
  if (!res.ok) throw new Error(`GET /api/visuals ${res.status}`);
  return res.json();
}

const RECONNECT_DELAY_MS = 3000;

/** Connects to the live WS feed, auto-reconnecting with a fixed backoff if the connection drops. */
export function connectLive(onMessage: (msg: LiveMessage) => void): () => void {
  let closed = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  function connect() {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${proto}//${window.location.host}/live`);
    ws.onmessage = (ev) => {
      try {
        onMessage(JSON.parse(ev.data));
      } catch {
        // ignore malformed frames
      }
    };
    ws.onclose = () => {
      if (!closed) reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS);
    };
  }

  connect();

  return () => {
    closed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    ws?.close();
  };
}
