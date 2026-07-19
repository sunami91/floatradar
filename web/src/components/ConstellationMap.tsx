import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";
import { formatDualTime } from "../dualTime.js";
import { C, FONT_DATA, FONT_DISPLAY } from "../theme.js";
import type { NewsStar } from "../types.js";

const HALO_STOPS = ["#3987e5", "#ffe08a", "#ff8a3d", "#ff3d5a"];
const SIZE = 520;
const MARGIN = 52;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
}
/** Hot/cold heat scale: blue (cold, low impact) through yellow/orange to red (hot, high impact) — carried by the article dot's fill. */
function colorForImpact(absImpact: number, maxImpact: number): string {
  const t = maxImpact <= 0 ? 0 : Math.min(1, absImpact / maxImpact);
  const segments = HALO_STOPS.length - 1;
  const seg = Math.min(segments - 1, Math.floor(t * segments));
  const segT = t * segments - seg;
  const a = hexToRgb(HALO_STOPS[seg]);
  const b = hexToRgb(HALO_STOPS[seg + 1]);
  return rgbToHex([lerp(a[0], b[0], segT), lerp(a[1], b[1], segT), lerp(a[2], b[2], segT)]);
}

function polar(cx: number, cy: number, r: number, deg: number) {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

/** Stable pseudo-random in [0,1) seeded by a string — same key always yields the same "random" value. */
function seededRandom(seed: string, salt: number): number {
  let h = salt;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return (h % 10000) / 10000;
}

export function ConstellationMap({ news, haltedSyms = new Set() }: { news: NewsStar[]; haltedSyms?: Set<string> }) {
  const [hoverItem, setHoverItem] = useState<NewsStar | null>(null);

  const groups = useMemo(() => {
    const bySym = new Map<string, NewsStar[]>();
    for (const n of news) {
      const list = bySym.get(n.sym) ?? [];
      list.push(n);
      bySym.set(n.sym, list);
    }
    return [...bySym.entries()].slice(0, 10);
  }, [news]);

  const symsOnly = groups.map(([sym]) => sym).join(",");

  // Jittered 2-column grid — spreads stars across the *full* canvas (like a real constellation
  // chart) with generous cells, leaving enough clearance for each star's (now longer) article
  // lines to never overlap a neighboring star's cluster.
  const starPositions = useMemo(() => {
    const syms = groups.map(([s]) => s);
    const cols = 2;
    const rows = Math.max(1, Math.ceil(syms.length / cols));
    const cellW = (SIZE - MARGIN * 2) / cols;
    const cellH = (SIZE - MARGIN * 2) / rows;
    const positions: Record<string, { x: number; y: number }> = {};
    syms.forEach((sym, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const jitterX = (seededRandom(sym, 11) - 0.5) * cellW * 0.4;
      const jitterY = (seededRandom(sym, 12) - 0.5) * cellH * 0.4;
      positions[sym] = {
        x: MARGIN + col * cellW + cellW / 2 + jitterX,
        y: MARGIN + row * cellH + cellH / 2 + jitterY,
      };
    });
    return positions;
  }, [symsOnly]);

  const maxImpact = Math.max(...news.map((n) => Math.abs(n.priceImpact ?? 0)), 1);

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs" style={{ fontFamily: FONT_DATA, color: C.faint }}>
          star = ticker · dot = article · color = cold→hot impact
        </span>
        <span className="text-xs" style={{ fontFamily: FONT_DATA, color: C.faint }}>
          {news.length} article{news.length === 1 ? "" : "s"}
        </span>
      </div>

      {groups.length === 0 ? (
        <div className="text-sm py-10 text-center" style={{ color: C.faint, fontFamily: FONT_DATA }}>
          No news cached yet this cycle.
        </div>
      ) : (
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="mx-auto block">
          <defs>
            <filter id="star-glow" x="-100%" y="-100%" width="300%" height="300%">
              <feGaussianBlur stdDeviation="1.6" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {groups.map(([sym, items]) => {
            const starPos = starPositions[sym];
            if (!starPos) return null;
            const halted = haltedSyms.has(sym);

            // The star's shockwave reflects its most market-moving article — bigger price
            // impact reads as a larger, faster-pulsing ring; little/no impact barely ripples.
            const starImpactT = items.reduce((max, it) => {
              const t = maxImpact <= 0 ? 0 : Math.abs(it.priceImpact ?? 0) / maxImpact;
              return Math.max(max, t);
            }, 0);
            const starWaveR = 13 + starImpactT * 40;
            const starWaveDuration = 2.4 - starImpactT * 1.5;

            return (
              <g key={sym} opacity={halted ? 0.55 : 1}>
                {items.map((item, di) => {
                  const dotAngle = seededRandom(`${sym}-${di}`, 21) * 360;
                  const dotRadius = 70 + seededRandom(`${sym}-${di}`, 22) * 50;
                  const dotPos = polar(starPos.x, starPos.y, dotRadius, dotAngle);
                  const impact = Math.abs(item.priceImpact ?? 0);
                  const color = colorForImpact(impact, maxImpact);
                  const dotKey = `${sym}-${di}`;

                  // A sharp right-angle elbow — "45-90 degree bends, strong change of
                  // direction" — instead of a smooth curve: straight segments through one
                  // corner point, picked horizontal-first or vertical-first per seed.
                  const horizontalFirst = seededRandom(dotKey, 26) > 0.5;
                  const elbowX = horizontalFirst ? dotPos.x : starPos.x;
                  const elbowY = horizontalFirst ? starPos.y : dotPos.y;

                  return (
                    <g key={di} onMouseEnter={() => setHoverItem(item)} onMouseLeave={() => setHoverItem(null)} style={{ cursor: "pointer" }}>
                      {/* thin white elbowed line linking the star to its article, like a real star-chart edge */}
                      <path
                        d={`M ${starPos.x} ${starPos.y} L ${elbowX} ${elbowY} L ${dotPos.x} ${dotPos.y}`}
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth={0.75}
                        opacity={0.35}
                      />
                      <circle cx={dotPos.x} cy={dotPos.y} r={3.5} fill={item.priceImpact != null ? color : C.faint} />
                    </g>
                  );
                })}

                <circle
                  className="fr-shockwave"
                  cx={starPos.x}
                  cy={starPos.y}
                  r={5.5}
                  fill="none"
                  stroke={halted ? C.critical : "#fff"}
                  strokeWidth={1.5}
                  style={
                    {
                      animationDuration: `${starWaveDuration}s`,
                      "--wave-r0": 5.5,
                      "--wave-r1": starWaveR,
                      "--wave-sw0": 1.5,
                      "--wave-sw1": 0.25,
                    } as React.CSSProperties
                  }
                />
                <circle cx={starPos.x} cy={starPos.y} r={13} fill={halted ? C.critical : "#fff"} opacity={0.07} filter="url(#star-glow)" />
                <circle cx={starPos.x} cy={starPos.y} r={5.5} fill={halted ? C.critical : "#fff"} filter="url(#star-glow)" />
                <text x={starPos.x} y={starPos.y - 12} textAnchor="middle" fontFamily={FONT_DISPLAY} fontSize={12} fontWeight={700} fill={C.text}>
                  {sym}
                  {halted && (
                    <tspan dx={4} fontSize={9} fill={C.critical}>
                      HALT
                    </tspan>
                  )}
                </text>
              </g>
            );
          })}
        </svg>
      )}

      <div className="mt-1 h-10">
        <AnimatePresence mode="wait">
          {hoverItem && (
            <motion.div
              key={`${hoverItem.sym}-${hoverItem.timestamp}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.12 }}
              className="px-3 py-2 text-xs truncate"
              style={{ background: C.panelUp, border: `1px solid ${C.line}`, borderRadius: 8, fontFamily: FONT_DATA, color: C.dim }}
            >
              <span className="font-bold" style={{ fontFamily: FONT_DISPLAY, color: C.text }}>
                {hoverItem.sym}
              </span>{" "}
              {hoverItem.headline} · {formatDualTime(hoverItem.timestamp)}
              {hoverItem.priceImpact != null && (
                <span style={{ color: hoverItem.priceImpact >= 0 ? C.good : C.critical }}>
                  {" "}
                  · {hoverItem.priceImpact > 0 ? "+" : ""}
                  {hoverItem.priceImpact.toFixed(1)}%
                </span>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
