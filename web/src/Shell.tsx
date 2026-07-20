import { AnimatePresence, motion } from "framer-motion";
import { Bot, Orbit, Radar as RadarIcon, Radio, Telescope } from "lucide-react";
import { useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { GalaxyBackdrop } from "./components/GalaxyBackdrop.js";
import { requestNotificationPermission } from "./notifications.js";
import { C, FONT_DATA, FONT_DISPLAY } from "./theme.js";
import type { DashboardData } from "./useDashboardData.js";

const NAV = [
  { to: "/observatory", label: "Observatory", icon: Telescope, end: true },
  { to: "/galaxy", label: "Galaxy Map", icon: Orbit, end: true },
  { to: "/agents", label: "Agents", icon: Bot, end: false },
];

export function Shell({ data }: { data: DashboardData }) {
  const location = useLocation();
  const [alertPermission, setAlertPermission] = useState<NotificationPermission | "unsupported">(
    typeof Notification === "undefined" ? "unsupported" : Notification.permission
  );

  const pageTitle = NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)))?.label ?? "FloatRadar";

  return (
    <div className="min-h-screen flex" style={{ color: C.text, position: "relative" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=JetBrains+Mono:wght@400;700&display=swap');`}</style>
      <GalaxyBackdrop />

      {/* sidebar — position:relative so it paints above the fixed backdrop (positioned elements
          paint after plain in-flow content in the same stacking context, regardless of DOM order) */}
      <aside
        className="w-64 shrink-0 flex flex-col p-4 glass-chrome"
        style={{ borderRight: `1px solid rgba(255,255,255,0.1)`, position: "relative", zIndex: 1 }}
      >
        <div className="flex items-center gap-2 px-2 py-3 mb-4">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center"
            style={{ background: `${C.brand}22`, border: `1px solid ${C.brand}55` }}
          >
            <RadarIcon size={18} color={C.brand} />
          </div>
          <div>
            <div className="font-bold tracking-wide text-lg leading-none" style={{ fontFamily: FONT_DISPLAY }}>
              FLOAT<span style={{ color: C.brand }}>RADAR</span>
            </div>
            <div className="text-xs" style={{ color: C.faint, fontFamily: FONT_DATA }}>
              live momentum scanner
            </div>
          </div>
        </div>

        <nav className="flex flex-col gap-1">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${isActive ? "" : "hover:bg-white/5"}`
              }
              style={({ isActive }) => ({
                fontFamily: FONT_DATA,
                color: isActive ? C.brand : C.dim,
                background: isActive ? `${C.brand}18` : "transparent",
              })}
            >
              <item.icon size={16} />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto pt-4 text-xs" style={{ fontFamily: FONT_DATA, color: C.faint }}>
          <div className="flex items-center gap-2">
            <Radio size={12} color={data.degraded ? C.warning : C.good} />
            {data.degraded ? "degraded — retrying" : "live"}
          </div>
        </div>
      </aside>

      {/* main column */}
      <div className="flex-1 flex flex-col min-w-0" style={{ position: "relative", zIndex: 1 }}>
        <header
          className="flex items-center justify-between gap-4 px-6 py-4 shrink-0 glass-chrome"
          style={{ borderBottom: `1px solid rgba(255,255,255,0.1)` }}
        >
          <div>
            <h1 className="text-xl font-bold tracking-wide" style={{ fontFamily: FONT_DISPLAY }}>
              {pageTitle}
            </h1>
            <p className="text-xs" style={{ color: C.faint, fontFamily: FONT_DATA }}>
              float cap {data.config?.floatCapM ?? 20}M · poll every {data.config?.pollSecs ?? 90}s
            </p>
          </div>
          <div className="flex items-center gap-3">
            {alertPermission !== "unsupported" && alertPermission !== "granted" && (
              <button
                onClick={() => requestNotificationPermission().then(setAlertPermission)}
                className="px-3 py-1.5 text-xs uppercase tracking-wider rounded-md"
                style={{ background: C.panelUp, color: C.dim, border: `1px solid ${C.line}`, fontFamily: FONT_DATA }}
              >
                Enable alerts
              </button>
            )}
            {alertPermission === "granted" && (
              <span className="text-xs uppercase tracking-wider" style={{ color: C.good, fontFamily: FONT_DATA }}>
                alerts on
              </span>
            )}
          </div>
        </header>

        <main className="flex-1 min-w-0 p-6 overflow-y-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.15 }}
            >
              <Outlet context={data} />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
