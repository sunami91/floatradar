import { useCallback, useEffect, useRef, useState } from "react";
import { connectLive, fetchAgents, fetchCandidates, fetchConfig, fetchHotList, fetchVisuals } from "./api.js";
import { notify, shouldFireAlert, type Tag } from "./notifications.js";
import type { AgentSummary, Candidate, PublicConfig, TickerView, VisualsSnapshot } from "./types.js";

const POLL_FALLBACK_MS = 20_000;
const DEFAULT_ALERT_COOLDOWN_MIN = 30; // matches config.json until /api/config resolves
const EMPTY_VISUALS: VisualsSnapshot = { comets: [], gravity: [], news: [] };

export type DashboardData = ReturnType<typeof useDashboardData>;

export function useDashboardData() {
  const [hot, setHot] = useState<TickerView[]>([]);
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [visuals, setVisuals] = useState<VisualsSnapshot>(EMPTY_VISUALS);
  const [degraded, setDegraded] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);

  const prevTags = useRef<Map<string, Tag>>(new Map());
  const lastFiredAt = useRef<Map<string, number>>(new Map());
  const alertCooldownMinRef = useRef(DEFAULT_ALERT_COOLDOWN_MIN);

  const fireAlertsFor = useCallback((list: TickerView[]) => {
    for (const t of list) {
      const prevTag = prevTags.current.get(t.sym);
      if (shouldFireAlert(t.sym, prevTag, t.tag, alertCooldownMinRef.current, lastFiredAt.current)) {
        const rung = t.rvLadder[t.rvLadder.length - 1];
        notify(t.sym, t.tag, rung ? `RV ${rung.rv}x · $${t.price?.toFixed(2) ?? "-"}` : "");
      }
      prevTags.current.set(t.sym, t.tag);
    }
  }, []);

  const refreshSnapshot = useCallback(async () => {
    try {
      const [h, a, c, v] = await Promise.all([fetchHotList(), fetchAgents(), fetchCandidates(), fetchVisuals()]);
      fireAlertsFor(h);
      setHot(h);
      setAgents(a);
      setCandidates(c);
      setVisuals(v);
      setLastUpdated(new Date().toISOString());
      setDegraded(false);
    } catch {
      setDegraded(true);
    }
  }, [fireAlertsFor]);

  useEffect(() => {
    fetchConfig()
      .then((cfg) => {
        setConfig(cfg);
        alertCooldownMinRef.current = cfg.alertCooldownMin;
      })
      .catch(() => {});

    refreshSnapshot();

    const disconnect = connectLive((msg) => {
      if (msg.type === "snapshot") {
        fireAlertsFor(msg.data.hot);
        setHot(msg.data.hot);
        setAgents(msg.data.agents);
        setCandidates(msg.data.candidates);
        setVisuals(msg.data.visuals);
        setLastUpdated(new Date().toISOString());
      }
    });

    const pollId = setInterval(refreshSnapshot, POLL_FALLBACK_MS);

    return () => {
      disconnect();
      clearInterval(pollId);
    };
  }, [fireAlertsFor, refreshSnapshot]);

  return { hot, agents, candidates, visuals, degraded, lastUpdated, config };
}
