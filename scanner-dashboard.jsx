import React, { useState, useMemo } from "react";

/* ============================================================
   FLOATRADAR — low-float momentum cockpit (prototype, mock data)
   Signature element: the RV Momentum Ladder — each hot ticker's
   relative-volume climb rendered as ascending rungs over time.
   ============================================================ */

const C = {
  bg: "#0A0D13",
  panel: "#10141D",
  panelUp: "#161C28",
  line: "#1F2734",
  text: "#E8ECF3",
  dim: "#8A94A6",
  faint: "#4A5468",
  heat3: "#FF3D5A", // blazing
  heat2: "#FF7A2F", // hot
  heat1: "#FFB020", // warming
  cyan: "#3DD6F5",
  green: "#2EE6A8",
  red: "#FF5C5C",
  violet: "#A78BFA",
};

const FONT_DATA = "'JetBrains Mono','SFMono-Regular',Consolas,monospace";
const FONT_DISPLAY = "'Barlow Condensed','Arial Narrow',sans-serif";

/* ---------------- mock data (parsed from the discord feed) ------------- */

const TICKERS = [
  {
    sym: "KLRS",
    rank: 1,
    score: 94,
    price: 5.85,
    floatM: 8.5,
    mcM: 110,
    tag: "BREAKOUT",
    halted: false,
    rvLadder: [
      { t: "14:02", rv: 12 },
      { t: "15:11", rv: 45 },
      { t: "16:25", rv: 130 },
    ],
    priceChg: { "5m": 9, "30m": 18, "1h": 27, day: 31 },
    vol: 5,
    whale: { size: "$412K sweep", t: "16:18" },
    news: { title: "Kalaris Therapeutics reports positive Phase 2 data", age: "5h", url: "#" },
    filings: ["8-K"],
  },
  {
    sym: "GLXG",
    rank: 2,
    score: 81,
    price: 2.14,
    floatM: 4.2,
    mcM: 19,
    tag: "SQUEEZE",
    halted: false,
    rvLadder: [
      { t: "15:40", rv: 8 },
      { t: "16:05", rv: 22 },
      { t: "16:25", rv: 61 },
    ],
    priceChg: { "5m": 6, "30m": 14, "1h": 19, day: 24 },
    vol: 4,
    whale: { size: "CTB 531% · 0 borrow", t: "16:25" },
    news: null,
    filings: [],
  },
  {
    sym: "LESL",
    rank: 3,
    score: 62,
    price: 2.95,
    floatM: 8.8,
    mcM: 26,
    tag: "KNOWN RUNNER",
    halted: false,
    rvLadder: [
      { t: "13:55", rv: 3 },
      { t: "16:10", rv: 8 },
    ],
    priceChg: { "5m": 2, "30m": 4, "1h": 7, day: 7 },
    vol: 2,
    whale: null,
    news: null,
    filings: ["IND"],
  },
  {
    sym: "LVLU",
    rank: 4,
    score: 48,
    price: 11.4,
    floatM: 3.1,
    mcM: 41,
    tag: "HALTED ↓",
    halted: true,
    rvLadder: [
      { t: "16:12", rv: 14 },
      { t: "16:25", rv: 14 },
    ],
    priceChg: { "5m": 0, "30m": -4, "1h": 11.8, day: 11.8 },
    vol: 3,
    whale: null,
    news: null,
    filings: [],
  },
];

const EXCLUDED = [
  { sym: "GRML", reason: "Float 127M > 20M cap", note: "RV 39x→127x — hot but fat float" },
  { sym: "JSPR", reason: "Float 25M > 20M cap", note: "↓3% fading" },
];

const STREAM = [
  { t: "16:36", sym: "GRML", kind: "rv", text: "RV 39x → 127x (Δ+88x / 3h15m)" },
  { t: "16:25", sym: "GLXG", kind: "whale", text: "CTB 531.74% · zero borrow available" },
  { t: "16:25", sym: "LVLU", kind: "halt", text: "HALTED DOWN · $11.40 · ↑11.76%" },
  { t: "16:18", sym: "KLRS", kind: "whale", text: "$412K sweep at ask" },
  { t: "16:25", sym: "KLRS", kind: "rv", text: "RV 45x → 130x (Δ+85x / 1h14m)" },
  { t: "15:12", sym: "KLRS", kind: "news", text: "Kalaris Therapeutics — Phase 2 · FORM 8-K" },
];

/* ---------------- small pieces ---------------- */

const heatColor = (score) =>
  score >= 85 ? C.heat3 : score >= 65 ? C.heat2 : score >= 50 ? C.heat1 : C.faint;

function Badge({ children, color, filled }) {
  return (
    <span
      className="px-2 py-0.5 text-xs tracking-wider uppercase"
      style={{
        fontFamily: FONT_DATA,
        color: filled ? C.bg : color,
        background: filled ? color : "transparent",
        border: `1px solid ${color}`,
        borderRadius: 3,
        fontWeight: 700,
      }}
    >
      {children}
    </span>
  );
}

function VoltRating({ n }) {
  return (
    <span style={{ fontFamily: FONT_DATA, letterSpacing: 2 }} title={`Volatility ${n}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} style={{ color: i <= n ? C.heat2 : C.line }}>⚡</span>
      ))}
    </span>
  );
}

/* The signature: RV momentum ladder */
function RvLadder({ ladder, hot }) {
  const max = Math.max(...ladder.map((r) => r.rv));
  return (
    <div className="flex items-end gap-3 mt-3" style={{ height: 92 }}>
      {ladder.map((r, i) => {
        const h = 18 + (r.rv / max) * 60;
        const last = i === ladder.length - 1;
        const delta = i > 0 ? r.rv - ladder[i - 1].rv : null;
        return (
          <div key={i} className="flex flex-col items-center justify-end" style={{ minWidth: 64 }}>
            {delta !== null && delta !== 0 && (
              <div
                className="text-xs mb-1"
                style={{ fontFamily: FONT_DATA, color: last && hot ? C.heat3 : C.heat1 }}
              >
                +{delta}x
              </div>
            )}
            <div
              className="w-full flex items-start justify-center pt-1"
              style={{
                height: h,
                background: last
                  ? `linear-gradient(180deg, ${hot ? C.heat3 : C.heat2}, transparent)`
                  : `linear-gradient(180deg, ${C.line}, transparent)`,
                borderTop: `2px solid ${last ? (hot ? C.heat3 : C.heat2) : C.faint}`,
                borderRadius: "3px 3px 0 0",
              }}
            >
              <span
                className="text-sm font-bold"
                style={{ fontFamily: FONT_DATA, color: last ? C.text : C.dim }}
              >
                {r.rv}x
              </span>
            </div>
            <div className="text-xs mt-1" style={{ fontFamily: FONT_DATA, color: C.faint }}>
              {r.t}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TimeframeChips({ chg }) {
  return (
    <div className="flex gap-1.5 flex-wrap">
      {Object.entries(chg).map(([tf, v]) => (
        <div
          key={tf}
          className="px-2 py-1 text-center"
          style={{ background: C.panelUp, borderRadius: 4, minWidth: 52 }}
        >
          <div className="text-xs" style={{ color: C.faint, fontFamily: FONT_DATA }}>{tf}</div>
          <div
            className="text-xs font-bold"
            style={{ fontFamily: FONT_DATA, color: v > 0 ? C.green : v < 0 ? C.red : C.dim }}
          >
            {v > 0 ? "+" : ""}{v}%
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------------- hot ticker card ---------------- */

function TickerCard({ tk, onSelect, selected }) {
  const hc = heatColor(tk.score);
  const hot = tk.score >= 85;
  return (
    <div
      onClick={() => onSelect(tk.sym)}
      className="cursor-pointer p-4 transition-transform"
      style={{
        background: C.panel,
        border: `1px solid ${selected ? hc : C.line}`,
        borderLeft: `4px solid ${hc}`,
        borderRadius: 8,
        boxShadow: hot ? `0 0 24px ${hc}22` : "none",
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <span className="text-lg" style={{ fontFamily: FONT_DATA, color: C.faint }}>
            {String(tk.rank).padStart(2, "0")}
          </span>
          <span
            className="text-4xl font-bold tracking-wide"
            style={{ fontFamily: FONT_DISPLAY, color: C.text }}
          >
            {tk.sym}
          </span>
          <span className="text-lg" style={{ fontFamily: FONT_DATA, color: C.dim }}>
            ${tk.price.toFixed(2)}
          </span>
        </div>
        {/* heat score dial */}
        <div className="flex flex-col items-center" title="Heat score">
          <div
            className="flex items-center justify-center rounded-full"
            style={{
              width: 46, height: 46,
              background: `conic-gradient(${hc} ${tk.score * 3.6}deg, ${C.line} 0deg)`,
            }}
          >
            <div
              className="flex items-center justify-center rounded-full"
              style={{ width: 36, height: 36, background: C.panel }}
            >
              <span className="text-sm font-bold" style={{ fontFamily: FONT_DATA, color: hc }}>
                {tk.score}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="flex gap-1.5 mt-2 flex-wrap items-center">
        <Badge color={hc} filled={hot}>{tk.tag}</Badge>
        <Badge color={C.cyan}>FLOAT {tk.floatM}M</Badge>
        {tk.whale && <Badge color={C.violet} filled>🐋 WHALE</Badge>}
        {tk.news && <Badge color={C.green} filled>📰 NEWS</Badge>}
        {tk.halted && <Badge color={C.red} filled>HALT</Badge>}
        {tk.filings.map((f) => <Badge key={f} color={C.dim}>{f}</Badge>)}
      </div>

      <RvLadder ladder={tk.rvLadder} hot={hot} />

      <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
        <TimeframeChips chg={tk.priceChg} />
        <VoltRating n={tk.vol} />
      </div>

      {(tk.whale || tk.news) && (
        <div className="mt-3 pt-3 space-y-1" style={{ borderTop: `1px dashed ${C.line}` }}>
          {tk.whale && (
            <div className="text-sm" style={{ fontFamily: FONT_DATA, color: C.violet }}>
              🐋 {tk.whale.size} <span style={{ color: C.faint }}>· {tk.whale.t}</span>
            </div>
          )}
          {tk.news && (
            <a href={tk.news.url} className="block text-sm hover:underline" style={{ color: C.green }}>
              📰 {tk.news.title} <span style={{ fontFamily: FONT_DATA, color: C.faint }}>· {tk.news.age} ago</span>
            </a>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- stream + excluded ---------------- */

const streamColor = { rv: C.heat2, whale: C.violet, news: C.green, halt: C.red };
const streamIcon = { rv: "▲", whale: "🐋", news: "📰", halt: "⛔" };

function SignalStream() {
  return (
    <div className="p-4" style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8 }}>
      <h3 className="text-sm uppercase tracking-widest mb-3" style={{ fontFamily: FONT_DATA, color: C.dim }}>
        Signal stream
      </h3>
      <div className="space-y-2.5">
        {STREAM.map((e, i) => (
          <div key={i} className="flex gap-2 items-baseline text-sm">
            <span style={{ fontFamily: FONT_DATA, color: C.faint }}>{e.t}</span>
            <span style={{ color: streamColor[e.kind] }}>{streamIcon[e.kind]}</span>
            <span className="font-bold" style={{ fontFamily: FONT_DATA, color: C.text }}>{e.sym}</span>
            <span style={{ color: C.dim }}>{e.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ExcludedPanel() {
  return (
    <div className="p-4" style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8 }}>
      <h3 className="text-sm uppercase tracking-widest mb-3" style={{ fontFamily: FONT_DATA, color: C.dim }}>
        Filtered out · float &gt; 20M
      </h3>
      <div className="space-y-2">
        {EXCLUDED.map((e) => (
          <div key={e.sym} className="flex gap-2 items-baseline text-sm">
            <span className="font-bold line-through" style={{ fontFamily: FONT_DATA, color: C.faint }}>
              {e.sym}
            </span>
            <span style={{ color: C.faint }}>{e.reason}</span>
            <span style={{ color: C.dim }}>· {e.note}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- app ---------------- */

export default function App() {
  const [selected, setSelected] = useState("KLRS");
  const [minRv, setMinRv] = useState(0);

  const visible = useMemo(
    () => TICKERS.filter((t) => t.rvLadder[t.rvLadder.length - 1].rv >= minRv),
    [minRv]
  );

  return (
    <div className="min-h-screen p-4 md:p-6" style={{ background: C.bg, color: C.text }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=JetBrains+Mono:wght@400;700&display=swap');`}</style>

      {/* header */}
      <header className="flex items-end justify-between flex-wrap gap-3 mb-5">
        <div>
          <h1 className="text-3xl md:text-4xl font-bold tracking-wide" style={{ fontFamily: FONT_DISPLAY }}>
            FLOAT<span style={{ color: C.heat2 }}>RADAR</span>
          </h1>
          <p className="text-sm" style={{ color: C.faint, fontFamily: FONT_DATA }}>
            #all-in-one-scanner · parsed 16:36 · 214 msgs today · float cap 20M
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="text-xs uppercase tracking-wider" style={{ color: C.dim, fontFamily: FONT_DATA }}>
            Min RV
          </label>
          <select
            value={minRv}
            onChange={(e) => setMinRv(Number(e.target.value))}
            className="px-2 py-1 text-sm"
            style={{ background: C.panelUp, color: C.text, border: `1px solid ${C.line}`, borderRadius: 4, fontFamily: FONT_DATA }}
          >
            <option value={0}>all</option>
            <option value={10}>≥10x</option>
            <option value={50}>≥50x</option>
            <option value={100}>≥100x</option>
          </select>
        </div>
      </header>

      {/* alert banner for the #1 */}
      <div
        className="mb-5 px-4 py-3 flex items-center gap-3 flex-wrap"
        style={{
          background: `linear-gradient(90deg, ${C.heat3}1A, transparent)`,
          border: `1px solid ${C.heat3}55`,
          borderLeft: `4px solid ${C.heat3}`,
          borderRadius: 8,
        }}
      >
        <span className="text-xl">🔥</span>
        <span className="font-bold text-lg" style={{ fontFamily: FONT_DISPLAY }}>KLRS is blazing</span>
        <span className="text-sm" style={{ fontFamily: FONT_DATA, color: C.dim }}>
          RV 12x → 130x in 2h23m · whale sweep $412K · fresh 8-K news · float 8.5M
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* hot list */}
        <div className="lg:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4">
          {visible.map((tk) => (
            <TickerCard key={tk.sym} tk={tk} selected={selected === tk.sym} onSelect={setSelected} />
          ))}
        </div>

        {/* right rail */}
        <div className="space-y-4">
          <SignalStream />
          <ExcludedPanel />
          <div className="p-4 text-xs" style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, color: C.faint, fontFamily: FONT_DATA }}>
            HEAT = RV momentum 50% · whale 20% · news 15% · float tightness 15%. ⚡ volatility from
            price-change spread across 5m/30m/1h. Prototype — mock data.
          </div>
        </div>
      </div>
    </div>
  );
}
