import { Bot, Flame, Radar as RadarIcon, Shuffle, Telescope } from "lucide-react";
import { useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { CometRace } from "../components/CometRace.js";
import { ConstellationMap } from "../components/ConstellationMap.js";
import { GravityWell } from "../components/GravityWell.js";
import { PlanetField } from "../components/PlanetField.js";
import { StatTile } from "../components/StatTile.js";
import { generateDummyAgentsAndCandidates, generateDummyVisuals } from "../dummyData.js";
import { C, FONT_DATA } from "../theme.js";
import type { AgentSummary, Candidate, VisualsSnapshot } from "../types.js";
import type { DashboardData } from "../useDashboardData.js";

interface DummyState {
  visuals: VisualsSnapshot;
  agents: AgentSummary[];
  candidates: Candidate[];
}

function generateDummy(): DummyState {
  return { visuals: generateDummyVisuals(), ...generateDummyAgentsAndCandidates() };
}

export default function Observatory() {
  const { hot, agents, candidates, visuals, degraded } = useOutletContext<DashboardData>();
  const [dummy, setDummy] = useState<DummyState | null>(null);

  const activeAgents = dummy?.agents ?? agents;
  const activeCandidates = dummy?.candidates ?? candidates;
  const activeVisuals = dummy?.visuals ?? visuals;
  const haltedSyms = useMemo(
    () => new Set(activeVisuals.comets.filter((c) => c.isHalted).map((c) => c.sym)),
    [activeVisuals.comets]
  );

  const hotCount = hot.filter((t) => t.tag === "HOT").length;
  const blazingCount = hot.filter((t) => t.tag === "BLAZING").length;
  const onlineAgents = activeAgents.filter((a) => a.status === "online").length;
  const agreedCandidates = activeCandidates.filter((c) => c.contributingAgents.length >= 2).length;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex gap-4 flex-wrap">
          <StatTile icon={RadarIcon} label="Tickers watched" value={hot.length} sublabel="within float cap, live" accent={C.brand} />
          <StatTile
            icon={Flame}
            label="Hot / Blazing"
            value={`${hotCount} / ${blazingCount}`}
            sublabel="momentum tiers right now"
            accent={C.serious}
          />
          <StatTile
            icon={Telescope}
            label="Gap-up candidates"
            value={activeCandidates.length}
            sublabel={`${agreedCandidates} flagged by 2+ agents`}
            accent={C.good}
          />
          <StatTile icon={Bot} label="Agents online" value={`${onlineAgents}/${activeAgents.length}`} sublabel="signal jobs running" accent={C.brand} />
        </div>

        <div className="flex items-center gap-2">
          {dummy && (
            <span className="text-xs" style={{ fontFamily: FONT_DATA, color: C.warning }}>
              showing simulated data
            </span>
          )}
          <button
            onClick={() => setDummy(dummy ? null : generateDummy())}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs uppercase tracking-wider rounded-md"
            style={{
              fontFamily: FONT_DATA,
              color: dummy ? C.bg : C.dim,
              background: dummy ? C.warning : C.panelUp,
              border: `1px solid ${dummy ? C.warning : C.line}`,
            }}
          >
            <Shuffle size={12} />
            {dummy ? "Back to live" : "Dummy Data"}
          </button>
        </div>
      </div>

      {degraded && (
        <div
          className="px-4 py-3 text-sm"
          style={{ background: `${C.warning}18`, border: `1px solid ${C.warning}55`, borderRadius: 8, color: C.warning, fontFamily: FONT_DATA }}
        >
          ⚠ data source degraded — retrying…
        </div>
      )}

      <div className="p-5 glass-panel">
        <h2 className="text-sm uppercase tracking-widest mb-4" style={{ fontFamily: FONT_DATA, color: C.dim }}>
          Gap-Up Galaxy
        </h2>
        <PlanetField candidates={activeCandidates} agents={activeAgents} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="p-5 glass-panel">
          <h3 className="text-sm uppercase tracking-widest mb-3" style={{ fontFamily: FONT_DATA, color: C.dim }}>
            Comet Race · Top 10 Volume
          </h3>
          <CometRace comets={activeVisuals.comets} />
        </div>

        <div className="p-5 glass-panel">
          <h3 className="text-sm uppercase tracking-widest mb-3" style={{ fontFamily: FONT_DATA, color: C.dim }}>
            Gravity Well · Top 10 RV
          </h3>
          <GravityWell bodies={activeVisuals.gravity} />
        </div>

        <div className="p-5 glass-panel">
          <h3 className="text-sm uppercase tracking-widest mb-3" style={{ fontFamily: FONT_DATA, color: C.dim }}>
            Constellation Map · Top News
          </h3>
          <ConstellationMap news={activeVisuals.news} haltedSyms={haltedSyms} />
        </div>
      </div>
    </div>
  );
}
