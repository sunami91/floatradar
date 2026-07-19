import { motion } from "framer-motion";
import { Activity, Bot, Newspaper, OctagonAlert, TrendingUp } from "lucide-react";
import { Link } from "react-router-dom";
import { AGENT_COLOR, C, FONT_DATA, FONT_DISPLAY } from "../theme.js";
import type { AgentId, AgentSummary } from "../types.js";

const AGENT_ICON: Record<AgentId, typeof Bot> = {
  "rv-surge": TrendingUp,
  "news-watch": Newspaper,
  "halt-tracker": OctagonAlert,
  "volume-tracker": Activity,
};

/** Compact list row — avatar, name + role inline, status right-aligned. Click through to the full AgentDetail page for stats/description. */
export function AgentCard({ agent, index }: { agent: AgentSummary; index: number }) {
  const Icon = AGENT_ICON[agent.id];
  const color = AGENT_COLOR[agent.id];

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ scale: 1.015, y: -1 }}
      transition={{ opacity: { duration: 0.2, delay: index * 0.04 }, y: { duration: 0.2, delay: index * 0.04 }, scale: { duration: 0.15 } }}
    >
      <Link
        to={`/agents/${agent.id}`}
        className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/[0.04]"
        style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10 }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <motion.div
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{ background: `${color}22`, border: `1px solid ${color}55` }}
            animate={{ boxShadow: [`0 0 0px ${color}00`, `0 0 10px ${color}55`, `0 0 0px ${color}00`] }}
            transition={{ duration: 3, repeat: Infinity, ease: "easeInOut", delay: index * 0.3 }}
          >
            <Icon size={16} color={color} />
          </motion.div>
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-bold truncate" style={{ fontFamily: FONT_DISPLAY, fontSize: 16, color: C.text }}>
              {agent.name.replace(/ Tracker| Watcher/, "")}
            </span>
            <span className="text-xs uppercase tracking-wider shrink-0" style={{ fontFamily: FONT_DATA, color: C.faint }}>
              {agent.category}
            </span>
          </div>
        </div>

        <span
          className="flex items-center gap-1.5 text-xs shrink-0"
          style={{ fontFamily: FONT_DATA, color: agent.status === "online" ? C.good : C.faint }}
        >
          <span className="relative w-2 h-2">
            {agent.status === "online" && (
              <motion.span
                className="absolute inset-0 rounded-full"
                style={{ background: C.good }}
                animate={{ scale: [1, 2.2], opacity: [0.6, 0] }}
                transition={{ duration: 1.6, repeat: Infinity, ease: "easeOut", delay: index * 0.2 }}
              />
            )}
            <span className="absolute inset-0 rounded-full" style={{ background: agent.status === "online" ? C.good : C.faint }} />
          </span>
          {agent.status === "online" ? "Online" : "Idle"}
        </span>
      </Link>
    </motion.div>
  );
}
