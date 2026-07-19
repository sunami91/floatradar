import { useOutletContext } from "react-router-dom";
import { AgentCard } from "../components/AgentCard.js";
import type { DashboardData } from "../useDashboardData.js";

export default function Agents() {
  const { agents } = useOutletContext<DashboardData>();

  return (
    <div className="max-w-2xl space-y-2">
      {agents.map((a, i) => (
        <AgentCard key={a.id} agent={a} index={i} />
      ))}
    </div>
  );
}
