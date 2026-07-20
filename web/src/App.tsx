import { Navigate, Route, Routes } from "react-router-dom";
import { Shell } from "./Shell.js";
import AgentDetail from "./pages/AgentDetail.js";
import Agents from "./pages/Agents.js";
import { Galaxy } from "./pages/Galaxy.js";
import Observatory from "./pages/Observatory.js";
import { useDashboardData } from "./useDashboardData.js";

export default function App() {
  const data = useDashboardData();

  return (
    <Routes>
      <Route path="/" element={<Shell data={data} />}>
        <Route index element={<Navigate to="/observatory" replace />} />
        <Route path="observatory" element={<Observatory />} />
        <Route path="galaxy" element={<Galaxy />} />
        {/* Not in the sidebar — reachable only via the "view all →" link on Observatory. */}
        <Route path="agents" element={<Agents />} />
        <Route path="agents/:id" element={<AgentDetail />} />
      </Route>
    </Routes>
  );
}
