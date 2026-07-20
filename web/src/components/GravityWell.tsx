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
/** Hot (high) -> cold (low) at position `t` in [0,1] along the shared well-color ramp. */
function colorAtT(t: number): string {
  const segments = WELL_STOPS.length - 1;
  const seg = Math.min(segments - 1, Math.max(0, Math.floor(t * segments)));
  const segT = t * segments - seg;
  const a = hexToRgb(WELL_STOPS[seg]);
  const b = hexToRgb(WELL_STOPS[seg + 1]);
  return rgbToHex([lerp(a[0], b[0], segT), lerp(a[1], b[1], segT), lerp(a[2], b[2], segT)]);
}
function colorForRank(rank: number, total: number): string {
  return colorAtT(total <= 1 ? 0 : rank / (total - 1));
}
/** Same hot->cold ramp, but by a reading's own RV magnitude against the chart's shared max —
 * used for the heat-block row so a ticker whose values never get very high stays visibly cool. */
function colorForValue(v: number, maxV: number): string {
  return colorAtT(maxV <= 0 ? 1 : 1 - Math.min(1, Math.max(0, v / maxV)));
}

interface PathBody {
  sym: string;
  color: string;
  d: string;
  pts: { x: number; y: number }[];
  endpoint: { x: number; y: number };
  last30: number[];
  heat10: number[];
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
      // Exactly 10 blocks for the heat row — pad by repeating the earliest known reading if a
      // freshly-discovered ticker doesn't have 10 buckets yet, so every row stays the same width.
      const heat10 = b.rvSeries.slice(-10).map((p) => p.rv);
      while (heat10.length < 10) heat10.unshift(heat10[0] ?? 0);
      return {
        sym: b.sym,
        color: colorForRank(rank, ranked.length),
        d,
        pts,
        endpoint: pts[pts.length - 1],
        last30,
        heat10,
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
            const isHovered = hoverSym === p.sym;
            // Idle glow (nothing hovered) is half the strength of the hover glow — halved blur
            // radii, same color/opacity — so the resting chart reads calmer while hovering a
            // ticker still lights its line up exactly as strongly as before.
            const glow = isHovered
              ? `drop-shadow(0 0 1.5px ${p.color}) drop-shadow(0 0 3.5px ${p.color}99)`
              : `drop-shadow(0 0 0.75px ${p.color}) drop-shadow(0 0 1.75px ${p.color}99)`;
            return (
              <g key={p.sym} onMouseEnter={() => setHoverSym(p.sym)} onMouseLeave={() => setHoverSym(null)} style={{ cursor: "pointer" }}>
                <path
                  className="gravity-path"
                  d={p.d}
                  fill="none"
                  stroke={p.color}
                  strokeWidth={isHovered ? 2.5 : 1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={dimmed ? 0.25 : 0.95}
                  style={{
                    transition: "opacity 150ms, stroke-width 150ms, filter 150ms",
                    filter: dimmed ? undefined : glow,
                  }}
                />
                {/* Per-reading dots along the line — only for the hovered/selected series, so the
                    resting chart stays clean and they read as "here's exactly where each RV
                    reading landed" rather than clutter. */}
                {hoverSym === p.sym &&
                  p.pts.map((pt, pi) => (
                    <circle key={pi} cx={pt.x} cy={pt.y} r={2} fill={p.color} />
                  ))}
                {/* Endpoint dot: solid, always filled, same size as the per-reading dots above so
                    the whole line reads as one consistent dot size. */}
                <g transform={`translate(${p.endpoint.x}, ${p.endpoint.y})`}>
                  <circle r={2} fill={p.color} opacity={dimmed ? 0.35 : 1} style={{ transition: "opacity 150ms" }}>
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

      <div className="space-y-1.5 w-full mt-2">
        {paths.map((p) => {
          const current = p.last30[p.last30.length - 1];
          const selected = hoverSym === p.sym;
          const dimmed = hoverSym != null && !selected;
          return (
            <div
              key={p.sym}
              className="flex items-center gap-2 text-xs"
              style={{ fontFamily: FONT_DATA, cursor: "pointer", opacity: dimmed ? 0.4 : 1, transition: "opacity 150ms" }}
              onMouseEnter={() => setHoverSym(p.sym)}
              onMouseLeave={() => setHoverSym(null)}
            >
              <span className="w-10 shrink-0 font-bold" style={{ fontFamily: FONT_DISPLAY, color: C.text }}>
                {p.sym}
              </span>
              {/* Heat row — exactly 10 blocks, each one reading's own RV magnitude against the
                  chart's shared hot->cold scale (not a per-row scale), so a consistently-quiet
                  ticker stays visibly cool while a hot one lights up. The trailing value+delta
                  live in a fixed-width box so a 3- vs 4-digit reading (or the delta appearing on
                  select) never changes how much space is left for the blocks — otherwise every
                  row's flex-1 grid ends up a slightly different width and the columns drift out
                  of alignment with each other. */}
              <div className="flex-1 flex gap-1">
                {p.heat10.map((v, i) => (
                  <div key={i} style={{ flex: 1, height: 5, borderRadius: 2, background: colorForValue(v, niceMaxRv) }} />
                ))}
              </div>
              <div className="shrink-0 font-bold" style={{ width: 56, textAlign: "right", whiteSpace: "nowrap" }}>
                <span style={{ color: p.color }}>{current}x</span>
                {/* Delta only shows on the selected ticker, right in the row — no separate callout. */}
                {selected && p.delta !== 0 && (
                  <span className="ml-1" style={{ color: p.delta > 0 ? C.good : C.critical }}>
                    {p.delta > 0 ? "+" : ""}
                    {p.delta}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
