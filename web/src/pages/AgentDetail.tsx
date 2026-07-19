import { Activity, ArrowLeft, Bot, Newspaper, OctagonAlert, TrendingUp } from "lucide-react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { StatTile } from "../components/StatTile.js";
import { AGENT_COLOR, C, FONT_DATA, FONT_DISPLAY } from "../theme.js";
import type { AgentId } from "../types.js";
import type { DashboardData } from "../useDashboardData.js";

const AGENT_ICON: Record<AgentId, typeof Bot> = {
  "rv-surge": TrendingUp,
  "news-watch": Newspaper,
  "halt-tracker": OctagonAlert,
  "volume-tracker": Activity,
};

function relativeTime(iso: string | null): string {
  if (!iso) return "never";
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}min ago`;
  return `${Math.round(min / 60)}h ago`;
}

export default function AgentDetail() {
  const { id } = useParams<{ id: string }>();
  const { agents } = useOutletContext<DashboardData>();
  const agent = agents.find((a) => a.id === id);

  if (!agent) {
    return (
      <div className="text-sm" style={{ color: C.faint, fontFamily: FONT_DATA }}>
        Unknown agent "{id}".{" "}
        <Link to="/agents" style={{ color: C.brand }}>
          Back to agents
        </Link>
      </div>
    );
  }

  const Icon = AGENT_ICON[agent.id];
  const color = AGENT_COLOR[agent.id];

  return (
    <div className="space-y-5">
      <Link to="/agents" className="inline-flex items-center gap-1.5 text-sm" style={{ fontFamily: FONT_DATA, color: C.dim }}>
        <ArrowLeft size={14} /> All agents
      </Link>

      <div className="p-5" style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10 }}>
        <div className="flex items-start gap-4">
          <div
            className="w-14 h-14 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: `${color}18`, border: `1px solid ${color}44` }}
          >
            <Icon size={26} color={color} />
          </div>
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-2xl font-bold" style={{ fontFamily: FONT_DISPLAY, color: C.text }}>
                {agent.name}
              </h2>
              <span
                className="flex items-center gap-1.5 text-xs px-2 py-0.5 rounded-full"
                style={{
                  fontFamily: FONT_DATA,
                  color: agent.status === "online" ? C.good : C.faint,
                  border: `1px solid ${agent.status === "online" ? C.good : C.faint}55`,
                }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: agent.status === "online" ? C.good : C.faint }} />
                {agent.status}
              </span>
            </div>
            <div className="text-xs uppercase tracking-wider mt-1" style={{ fontFamily: FONT_DATA, color: C.faint }}>
              {agent.category}
            </div>
            <p className="text-sm mt-2 max-w-2xl" style={{ color: C.dim, fontFamily: FONT_DATA }}>
              {agent.description}
            </p>
          </div>
        </div>
      </div>

      <div className="flex gap-4 flex-wrap">
        <StatTile icon={Icon} label="Flagged now" value={agent.flagged.length} sublabel="tickers currently surfaced" accent={color} />
        <StatTile
          icon={Icon}
          label="Last run"
          value={relativeTime(agent.lastRunAt)}
          sublabel={agent.lastRunAt ?? "no data yet"}
          accent={color}
        />
      </div>

      <div className="p-5" style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10 }}>
        <h3 className="text-sm uppercase tracking-widest mb-3" style={{ fontFamily: FONT_DATA, color: C.dim }}>
          Currently flagged
        </h3>
        {agent.flagged.length === 0 ? (
          <div className="text-sm" style={{ color: C.faint, fontFamily: FONT_DATA }}>
            Nothing flagged right now.
          </div>
        ) : (
          <div className="space-y-2">
            {agent.flagged.map((f) => (
              <div key={f.sym} className="flex items-center gap-3 text-sm py-1.5" style={{ borderBottom: `1px solid ${C.line}` }}>
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />
                <span className="font-bold w-16" style={{ fontFamily: FONT_DISPLAY, fontSize: 16, color: C.text }}>
                  {f.sym}
                </span>
                <span style={{ fontFamily: FONT_DATA, color: C.dim }}>{f.metric}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
