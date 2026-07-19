import { animate, createScope, stagger, svg, type Scope } from "animejs";
import { useEffect, useMemo, useRef, useState } from "react";
import { C, FONT_DATA, FONT_DISPLAY } from "../theme.js";
import type { GravityBody } from "../types.js";

const WELL_STOPS = ["#ff3d5a", "#ff8a3d", "#ffe08a", "#3987e5"];
const RV_TICK_STEP = 25;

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
/** Trend line for the last 30min of readings, stretched to fill the space between the ticker name
 * and its RV value — replaces a long "12x→15x→22x" arrow chain with something that reads at a
 * glance. viewBox + preserveAspectRatio="none" lets it flex-stretch to whatever width its
 * container gives it while vector-effect keeps the stroke a constant weight regardless. */
function MiniSparkline({ values, color }: { values: number[]; color: string }) {
  const w = 100;
  const h = 12;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = Math.max(max - min, 1);
  const points = values.map((v, i) => ({
    x: (i / Math.max(values.length - 1, 1)) * w,
    y: h - ((v - min) / range) * h,
  }));
  const pts = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      style={{ display: "block", flex: "1 1 auto", minWidth: 24, height: 12, overflow: "visible" }}
    >
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth={1.3}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.85}
        vectorEffect="non-scaling-stroke"
      />
      {points.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={1.1} fill={color} />
      ))}
    </svg>
  );
}

function colorForRank(rank: number, total: number): string {
  const t = total <= 1 ? 0 : rank / (total - 1);
  const segments = WELL_STOPS.length - 1;
  const seg = Math.min(segments - 1, Math.floor(t * segments));
  const segT = t * segments - seg;
  const a = hexToRgb(WELL_STOPS[seg]);
  const b = hexToRgb(WELL_STOPS[seg + 1]);
  return rgbToHex([lerp(a[0], b[0], segT), lerp(a[1], b[1], segT), lerp(a[2], b[2], segT)]);
}

interface PathBody {
  sym: string;
  color: string;
  d: string;
  pts: { x: number; y: number }[];
  endpoint: { x: number; y: number };
  last30: number[];
  delta: number;
}

export function GravityWell({ bodies }: { bodies: GravityBody[] }) {
  const rootRef = useRef<SVGSVGElement>(null);
  const scopeRef = useRef<Scope | null>(null);
  const [hoverSym, setHoverSym] = useState<string | null>(null);

  const width = 380;
  const height = 220;
  const padLeft = 10;
  const padRight = 30;
  const padTop = 14;
  const padBottom = 22;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const top = useMemo(() => bodies.slice(0, 10), [bodies]);

  const { paths, rvTicks, timeTicks, niceMaxRv, maxSteps } = useMemo(() => {
    if (top.length === 0) return { paths: [] as PathBody[], rvTicks: [] as number[], timeTicks: [] as string[], niceMaxRv: RV_TICK_STEP, maxSteps: 0 };

    const allRv = top.flatMap((b) => b.rvSeries.map((p) => p.rv));
    const maxRvRaw = Math.max(...allRv, 1);
    const niceMaxRv = Math.max(RV_TICK_STEP, Math.ceil(maxRvRaw / RV_TICK_STEP) * RV_TICK_STEP);
    const maxSteps = Math.max(...top.map((b) => b.rvSeries.length), 1);

    const xFor = (idx: number, len: number) => {
      // Right-align each series so the latest point always sits at the same x (today's "now"),
      // regardless of how many buckets a freshly-discovered ticker has.
      const offset = maxSteps - len;
      return padLeft + ((offset + idx) / Math.max(maxSteps - 1, 1)) * plotW;
    };
    // Chart convention: 0 RV at the bottom axis, niceMaxRv at the top — higher RV rises.
    const yFor = (rv: number) => padTop + (1 - rv / niceMaxRv) * plotH;

    const ranked = [...top].sort((a, b) => b.rvSeries[b.rvSeries.length - 1].rv - a.rvSeries[a.rvSeries.length - 1].rv);

    const paths = ranked.map((b, rank) => {
      const pts = b.rvSeries.map((p, i) => ({ x: xFor(i, b.rvSeries.length), y: yFor(p.rv) }));
      const d = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
      // 6 buckets at 5min granularity = the last 30 minutes.
      const last30 = b.rvSeries.slice(-6).map((p) => p.rv);
      return {
        sym: b.sym,
        color: colorForRank(rank, ranked.length),
        d,
        pts,
        endpoint: pts[pts.length - 1],
        last30,
        delta: last30.length > 1 ? last30[last30.length - 1] - last30[0] : 0,
      };
    });

    const rvTicks: number[] = [];
    for (let v = 0; v <= niceMaxRv; v += RV_TICK_STEP) rvTicks.push(v);

    const timeTicks: string[] = Array.from({ length: maxSteps }, (_, i) => (i === maxSteps - 1 ? "now" : `-${(maxSteps - 1 - i) * 5}m`));

    return { paths, rvTicks, timeTicks, niceMaxRv, maxSteps };
  }, [top]);

  // Keying on the symbol set (not the `paths` array reference, which is a new
  // object every time `bodies` updates even when nothing meaningful changed)
  // avoids resetting the draw-in/breathing animation on every ~20s poll —
  // React still updates each path's `d` attribute directly via normal
  // reconciliation when RV values change; the effect only needs to rebind
  // when the underlying DOM nodes actually get replaced (symbol set changes).
  const pathsKey = paths.map((p) => p.sym).join(",");

  useEffect(() => {
    if (paths.length === 0) return;

    scopeRef.current = createScope({ root: rootRef }).add(() => {
      const drawables = svg.createDrawable(".gravity-path");
      animate(drawables, {
        draw: ["0 0", "0 1"],
        duration: 1100,
        delay: stagger(70),
        ease: "outQuad",
      });
    });

    return () => scopeRef.current?.revert();
  }, [pathsKey]);

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs" style={{ fontFamily: FONT_DATA, color: C.faint }}>
          higher &amp; redder = higher RV
        </span>
        <span className="text-xs" style={{ fontFamily: FONT_DATA, color: C.faint }}>
          RV every 5min, last 60min
        </span>
      </div>

      {paths.length === 0 ? (
        <div className="text-sm py-10 text-center" style={{ color: C.faint, fontFamily: FONT_DATA }}>
          No RV data yet this cycle.
        </div>
      ) : (
        <div style={{ position: "relative" }}>
        <svg
          ref={rootRef}
          viewBox={`0 0 ${width} ${height}`}
          style={{ display: "block", width: "100%", height: "auto", aspectRatio: `${width} / ${height}` }}
        >
          {/* RV axis — gridlines only; labels are a plain-CSS overlay below (see rvTicks map further
              down) so their font size stays a fixed pixel size like every other panel's text,
              instead of scaling with the chart's own viewBox. */}
          {rvTicks.map((rv) => {
            const y = padTop + (1 - rv / niceMaxRv) * plotH;
            return <line key={rv} x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke={C.line} strokeWidth={1} opacity={0.5} />;
          })}

          {/* time axis — gridlines only, every 5-min bucket from -60m through now */}
          {timeTicks.map((label, i) => {
            const x = padLeft + (i / Math.max(maxSteps - 1, 1)) * plotW;
            return <line key={i} x1={x} y1={padTop} x2={x} y2={height - padBottom} stroke={C.line} strokeWidth={1} opacity={0.25} />;
          })}

          {paths.map((p) => {
            const dimmed = hoverSym != null && hoverSym !== p.sym;
            return (
              <g key={p.sym} onMouseEnter={() => setHoverSym(p.sym)} onMouseLeave={() => setHoverSym(null)} style={{ cursor: "pointer" }}>
                <path
                  className="gravity-path"
                  d={p.d}
                  fill="none"
                  stroke={p.color}
                  strokeWidth={hoverSym === p.sym ? 2.5 : 1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={dimmed ? 0.25 : 0.95}
                  style={{
                    transition: "opacity 150ms, stroke-width 150ms",
                    filter: dimmed ? undefined : `drop-shadow(0 0 1.5px ${p.color}) drop-shadow(0 0 3.5px ${p.color}99)`,
                  }}
                />
                {/* Per-reading dots along the line — only for the hovered/selected series, so the
                    resting chart stays clean and they read as "here's exactly where each RV
                    reading landed" rather than clutter. Same size as the resting endpoint dot. */}
                {hoverSym === p.sym &&
                  p.pts.map((pt, pi) => (
                    <circle key={pi} cx={pt.x} cy={pt.y} r={3.5} fill={p.color} />
                  ))}
                {/* Endpoint dot: solid, always filled — the one dot that's never conditional on
                    hover, so there's always a clear "current value" marker on the right edge. */}
                <g transform={`translate(${p.endpoint.x}, ${p.endpoint.y})`}>
                  <circle r={hoverSym === p.sym ? 4.5 : 3.5} fill={p.color} opacity={dimmed ? 0.35 : 1} style={{ transition: "opacity 150ms, r 150ms" }}>
                    <title>
                      {p.sym} · {p.last30.join(", ")}x
                    </title>
                  </circle>
                </g>
              </g>
            );
          })}
        </svg>

        {/* Axis label overlay — plain CSS text at a fixed pixel size (matching Comet Race's own
            numbers) positioned by percentage over the chart, instead of SVG text whose size rides
            up and down with however wide the chart happens to render. */}
        {rvTicks.map((rv) => {
          const yPct = ((padTop + (1 - rv / niceMaxRv) * plotH) / height) * 100;
          return (
            <div
              key={rv}
              className="absolute"
              style={{
                left: `${((width - padRight + 4) / width) * 100}%`,
                top: `${yPct}%`,
                transform: "translateY(-50%)",
                fontFamily: FONT_DATA,
                fontSize: 11,
                color: C.faint,
                whiteSpace: "nowrap",
              }}
            >
              {rv}
            </div>
          );
        })}
        {timeTicks.map((label, i) => {
          const xPct = (padLeft + (i / Math.max(maxSteps - 1, 1)) * plotW) / width * 100;
          return (
            <div
              key={i}
              className="absolute"
              style={{
                left: `${xPct}%`,
                top: `${((height - padBottom + 12) / height) * 100}%`,
                transform: "translate(-50%, -50%)",
                fontFamily: FONT_DATA,
                fontSize: 11,
                color: C.faint,
                whiteSpace: "nowrap",
              }}
            >
              {label}
            </div>
          );
        })}
        </div>
      )}

      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 w-full mt-2">
        {paths.map((p) => {
          const current = p.last30[p.last30.length - 1];
          const selected = hoverSym === p.sym;
          const dimmed = hoverSym != null && !selected;
          return (
            <div
              key={p.sym}
              className="flex items-center gap-1.5 text-xs min-w-0"
              style={{ fontFamily: FONT_DATA, cursor: "pointer", opacity: dimmed ? 0.4 : 1, transition: "opacity 150ms" }}
              onMouseEnter={() => setHoverSym(p.sym)}
              onMouseLeave={() => setHoverSym(null)}
            >
              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: p.color }} />
              <span className="font-bold shrink-0" style={{ fontFamily: FONT_DISPLAY, color: C.text }}>
                {p.sym}
              </span>
              <MiniSparkline values={p.last30} color={p.color} />
              <span className="ml-auto shrink-0 font-bold" style={{ color: p.color }}>
                {current}x
              </span>
              {/* Delta only shows on the selected ticker, right in the row — no separate callout. */}
              {selected && p.delta !== 0 && (
                <span className="shrink-0" style={{ color: p.delta > 0 ? C.good : C.critical }}>
                  {p.delta > 0 ? "+" : ""}
                  {p.delta}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
