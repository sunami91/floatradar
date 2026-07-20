import { AnimatePresence, motion } from "framer-motion";
import { memo, useEffect, useRef, useState } from "react";
import { C, FONT_DATA, FONT_DISPLAY } from "../theme.js";
import type { Comet } from "../types.js";

// Hot (red) -> warm (orange) -> neutral (yellow/white) -> cold (blue), by rank.
const TRAIL_STOPS = ["#ff3d5a", "#ff8a3d", "#ffe08a", "#8fd6ff", "#3987e5"];
const RING_CYCLE_MS = 60_000;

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
function colorForRank(rank: number, total: number): string {
  const t = total <= 1 ? 0 : rank / (total - 1);
  const segments = TRAIL_STOPS.length - 1;
  const seg = Math.min(segments - 1, Math.floor(t * segments));
  const segT = t * segments - seg;
  const a = hexToRgb(TRAIL_STOPS[seg]);
  const b = hexToRgb(TRAIL_STOPS[seg + 1]);
  return rgbToHex([lerp(a[0], b[0], segT), lerp(a[1], b[1], segT), lerp(a[2], b[2], segT)]);
}
function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mm = Math.floor(totalSec / 60).toString().padStart(2, "0");
  const ss = (totalSec % 60).toString().padStart(2, "0");
  return `${mm}:${ss}`;
}

/**
 * Float rotation — today's volume / float shares, i.e. how many times the whole float has turned
 * over. Ranked hottest-first, colored on the same hot->cold scale as the lanes above. The bar
 * splits into one segment per whole rotation (1x, 2x, 3x, ...) — like the gravity well's heat
 * blocks — rather than one continuous fill, and the number of segments itself expands to whatever
 * the hottest ticker actually reached, so a 3.6x day shows 4 segments (the last one 60% full)
 * instead of clipping everything into a single 0-1x bar.
 */
function FloatRotationBars({
  comets,
  hoverSym,
  setHoverSym,
}: {
  comets: Comet[];
  hoverSym: string | null;
  setHoverSym: (sym: string | null) => void;
}) {
  const rows = comets
    .filter((c): c is Comet & { floatRotation: number } => c.floatRotation != null)
    .map((c) => ({ sym: c.sym, rotation: c.floatRotation }))
    .sort((a, b) => b.rotation - a.rotation);
  if (rows.length === 0) return null;

  const maxRotation = Math.max(1, ...rows.map((r) => r.rotation));
  const numSegments = Math.max(1, Math.ceil(maxRotation));
  const nameColW = 56;
  const valueColW = 48;

  return (
    <div className="mt-4 pt-5" style={{ borderTop: `1px solid ${C.line}` }}>
      <div className="text-xs mb-3" style={{ fontFamily: FONT_DATA, color: C.faint }}>
        1x = full float traded
      </div>

      {/* One "Nx float" label per segment boundary. */}
      <div className="relative h-4 mb-1" style={{ marginLeft: nameColW, marginRight: valueColW }}>
        {Array.from({ length: numSegments }, (_, s) => (
          <span
            key={s}
            className="absolute -translate-x-1/2 whitespace-nowrap text-xs"
            style={{ left: `${((s + 1) / numSegments) * 100}%`, color: C.faint, fontFamily: FONT_DATA }}
          >
            {s + 1}x float
          </span>
        ))}
      </div>

      <div className="grid gap-y-1.5" style={{ gridTemplateColumns: `${nameColW}px 1fr ${valueColW}px` }}>
        {rows.map((r, i) => {
          const color = colorForRank(i, rows.length);
          const dimmed = hoverSym != null && hoverSym !== r.sym;
          const rowStyle: React.CSSProperties = {
            opacity: dimmed ? 0.35 : 1,
            transition: "opacity 150ms",
            cursor: "pointer",
          };
          const enterLeave = {
            onMouseEnter: () => setHoverSym(r.sym),
            onMouseLeave: () => setHoverSym(null),
          };
          return (
            <div key={r.sym} style={{ display: "contents" }}>
              <span
                className="text-xs font-bold text-right pr-2 self-center"
                style={{ fontFamily: FONT_DISPLAY, fontSize: 13, color: C.text, ...rowStyle }}
                {...enterLeave}
              >
                {r.sym}
              </span>
              <div className="flex gap-1 self-center" style={rowStyle} {...enterLeave}>
                {Array.from({ length: numSegments }, (_, s) => {
                  const fillFrac = Math.max(0, Math.min(1, r.rotation - s));
                  return (
                    <div key={s} className="relative flex-1 h-2 overflow-hidden" style={{ borderRadius: 2, background: C.line }}>
                      <div className="absolute inset-y-0 left-0" style={{ width: `${fillFrac * 100}%`, borderRadius: 2, background: color }} />
                    </div>
                  );
                })}
              </div>
              <span className="text-xs text-right self-center" style={{ fontFamily: FONT_DATA, color, ...rowStyle }} {...enterLeave}>
                {r.rotation.toFixed(1)}x
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function IceShard({ size = 8, rotate = 0, opacity = 0.85 }: { size?: number; rotate?: number; opacity?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" style={{ transform: `rotate(${rotate}deg)`, display: "block" }}>
      <polygon points="5,0 8,5 5,10 2,5" fill="#cfeeff" stroke="#eaf9ff" strokeWidth={0.6} opacity={opacity} />
    </svg>
  );
}

/** Burst of shards flying outward + fading — plays once on halt->resume, then unmounts. */
function ShatterBurst() {
  const count = 8;
  return (
    <>
      {Array.from({ length: count }, (_, si) => {
        const angle = (si / count) * 360 + (si % 2) * 12;
        const dist = 18 + (si % 3) * 6;
        const dx = Math.cos((angle * Math.PI) / 180) * dist;
        const dy = Math.sin((angle * Math.PI) / 180) * dist;
        return (
          <motion.div
            key={si}
            className="absolute top-1/2 left-0"
            initial={{ x: 0, y: 0, opacity: 1, rotate: 0, scale: 1 }}
            animate={{ x: dx, y: dy, opacity: 0, rotate: angle * 2, scale: 0.3 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
            style={{ pointerEvents: "none" }}
          >
            <IceShard size={6} rotate={angle} />
          </motion.div>
        );
      })}
    </>
  );
}

/**
 * Countdown ring — an outer halo concentric with the comet head, not offset beside it. Drains in
 * real time (one lap per RING_CYCLE_MS) plus a per-second tick flash.
 */
function HaltRing({ haltedAt, nowTick }: { haltedAt: string; nowTick: number }) {
  const elapsedMs = nowTick - Date.parse(haltedAt);
  const cycleT = (elapsedMs % RING_CYCLE_MS) / RING_CYCLE_MS;
  const r = 9; // bigger than the comet head's own radius (6px) so the ring sits as a halo around it
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * cycleT;
  const tickOn = Math.floor(elapsedMs / 1000) % 2 === 0;
  const size = r * 2 + 4;
  const c = size / 2;

  return (
    <svg
      width={size}
      height={size}
      className="absolute top-1/2 left-1/2 z-0"
      style={{ transform: "translate(-50%, -50%)", pointerEvents: "none" }}
    >
      <circle cx={c} cy={c} r={r} fill="none" stroke={`${C.critical}2a`} strokeWidth={1.5} />
      <circle
        className="fr-blink"
        cx={c}
        cy={c}
        r={r}
        fill="none"
        stroke={C.critical}
        strokeWidth={1.5}
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        strokeLinecap="round"
        transform={`rotate(-90 ${c} ${c})`}
        style={{ animationDuration: "1.8s" }}
        opacity={tickOn ? 0.95 : 0.55}
      />
    </svg>
  );
}

/** "HALTED" + elapsed-time label, positioned next to (not on top of) the comet+ring. */
function HaltLabel({ haltedAt, nowTick }: { haltedAt: string; nowTick: number }) {
  const elapsedMs = nowTick - Date.parse(haltedAt);
  const tickOn = Math.floor(elapsedMs / 1000) % 2 === 0;
  return (
    <div className="leading-tight whitespace-nowrap">
      <div style={{ fontFamily: FONT_DATA, fontSize: 8, color: C.critical, opacity: tickOn ? 1 : 0.55, transition: "opacity 0.2s" }}>HALTED</div>
      <div style={{ fontFamily: FONT_DATA, fontSize: 10, color: C.critical }} title="Time since halt">
        {formatElapsed(elapsedMs)}
      </div>
    </div>
  );
}

function CometRaceImpl({ comets }: { comets: Comet[] }) {
  const top = comets.slice(0, 10);
  const maxVolume = Math.max(...top.map((c) => c.volume), 1);
  // Keying on symbols (not just .length) matters: if the top-10 set swaps to a
  // different set of tickers at the same count (e.g. live data <-> dummy data,
  // or the ranking reshuffling), every `key={c.sym}` element gets destroyed and
  // recreated by React — the shatter-detection effect below needs to see that.
  const symsKey = top.map((c) => c.sym).join(",");
  const haltedKey = top.map((c) => (c.isHalted ? "1" : "0")).join("");
  const anyHalted = top.some((c) => c.isHalted);

  const [nowTick, setNowTick] = useState(() => Date.now());
  const [shattering, setShattering] = useState<Set<string>>(new Set());
  const [hoverSym, setHoverSym] = useState<string | null>(null);
  const prevHaltedRef = useRef<Map<string, boolean>>(new Map());

  useEffect(() => {
    if (!anyHalted) return;
    const id = setInterval(() => setNowTick(Date.now()), 250);
    return () => clearInterval(id);
  }, [anyHalted]);

  // Detect halt -> resume transitions per symbol and fire a one-shot shatter burst.
  useEffect(() => {
    const prev = prevHaltedRef.current;
    const newlyResumed = top.filter((c) => (prev.get(c.sym) ?? false) && !c.isHalted).map((c) => c.sym);
    const nextMap = new Map<string, boolean>();
    for (const c of top) nextMap.set(c.sym, c.isHalted);
    prevHaltedRef.current = nextMap;

    if (newlyResumed.length === 0) return;
    setShattering((s) => new Set([...s, ...newlyResumed]));
    const t = setTimeout(() => {
      setShattering((s) => {
        const next = new Set(s);
        newlyResumed.forEach((sym) => next.delete(sym));
        return next;
      });
    }, 650);
    return () => clearTimeout(t);
  }, [symsKey, haltedKey]);

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs" style={{ fontFamily: FONT_DATA, color: C.faint }}>
          leader → finish line
        </span>
        <span className="text-xs" style={{ fontFamily: FONT_DATA, color: C.faint }}>
          volume, highest first
        </span>
      </div>
      {top.length === 0 ? (
        <div className="text-sm py-6 text-center" style={{ color: C.faint, fontFamily: FONT_DATA }}>
          No volume data yet this cycle.
        </div>
      ) : (
        top.map((c, i) => {
          const comet = { ...c, progress: c.volume / maxVolume };
          const color = colorForRank(i, top.length);
          const trailPct = Math.max(comet.progress * 96, 3);
          const dimmed = hoverSym != null && hoverSym !== c.sym;
          return (
            <div
              key={c.sym}
              className="relative h-8 flex items-center rounded transition-colors duration-150 hover:bg-white/[0.03]"
              style={{
                borderBottom: `1px solid ${C.line}`,
                opacity: dimmed ? 0.4 : 1,
                // Selecting a ticker from the float-rotation section below needs this row to look
                // exactly as highlighted as a direct hover does — CSS :hover only fires for the
                // element the mouse is physically over, so the shared-selection case needs the
                // same background applied explicitly.
                background: hoverSym === c.sym ? "rgba(255,255,255,0.03)" : undefined,
                transition: "opacity 150ms, background-color 150ms",
              }}
              onMouseEnter={() => setHoverSym(c.sym)}
              onMouseLeave={() => setHoverSym(null)}
            >
              <span className="w-14 shrink-0 text-xs font-bold text-right pr-2" style={{ fontFamily: FONT_DISPLAY, fontSize: 13, color: C.text }}>
                {comet.sym}
              </span>

              {/* overflow-x-hidden keeps the trail strictly inside the lane — it can never bleed into the
                  ticker-name column — but leaves the vertical axis open so a near-the-end halted badge
                  can sit above the row instead of getting clipped when there's no room to its right. */}
              <div className="relative flex-1 h-full overflow-x-hidden">
                <div className="absolute inset-y-1/2 left-0 right-0 h-px" style={{ background: C.line }} />

                {!comet.isHalted && (
                  <div
                    className="absolute left-0 top-1/2 -translate-y-1/2 h-1 rounded-full overflow-hidden"
                    style={{
                      width: `${trailPct}%`,
                      // One continuous fade, transparent tail -> the comet's own full color right at
                      // the head — no white blend, so the trail always reads as "less of the comet's
                      // own color", not a separate white-hot core.
                      background: `linear-gradient(90deg, transparent, ${color}55 45%, ${color} 100%)`,
                      filter: "blur(0.5px)",
                    }}
                  >
                    {/* traveling glow in the comet's own color — same duration + delay as the head
                        blink below so the flash lands right as the sweep reaches the head */}
                    <div
                      className="fr-sweep absolute inset-0"
                      style={{
                        background: `linear-gradient(90deg, transparent 42%, ${color}cc 50%, transparent 58%)`,
                        backgroundSize: "260% 100%",
                        animationDuration: "7.2s",
                        animationDelay: `${i * 0.22}s`,
                      }}
                    />
                  </div>
                )}

                <div className="absolute top-1/2 -translate-y-1/2" style={{ left: `${comet.progress * 96}%` }}>
                  {comet.isHalted && (
                    <div className="comet-ice-trail absolute right-full top-1/2 -translate-y-1/2 flex items-center gap-1 pr-1.5">
                      {/* pi=4 sits closest to the comet head (rightmost), pi=0 farthest out
                          (leftmost). Delay is reversed (4-pi) so the shard nearest the head
                          twinkles first and the sequence reads as passing right -> left, away
                          from the head toward the tail. */}
                      {[0, 1, 2, 3, 4].map((pi) => (
                        <span
                          key={pi}
                          className="fr-twinkle block"
                          style={{ filter: "drop-shadow(0 0 1.5px #9fdcff)", animationDuration: "1.3s", animationDelay: `${(4 - pi) * 0.13}s` }}
                        >
                          <IceShard size={5 + (pi % 3) * 2} rotate={pi * 47} />
                        </span>
                      ))}
                    </div>
                  )}

                  {!comet.isHalted && (
                    <div className="absolute right-full top-1/2 -translate-y-1/2 flex items-center pr-0.5">
                      {[0, 1, 2].map((pi) => (
                        <span
                          key={pi}
                          className="fr-thrust block rounded-full mr-0.5"
                          style={{ width: 2.5, height: 2.5, background: color, animationDuration: "0.65s", animationDelay: `${pi * 0.14}s` }}
                        />
                      ))}
                    </div>
                  )}

                  {/* Countdown ring sits concentric with the head as an outer halo, sharing the
                      same center point — not offset beside it. */}
                  {comet.isHalted && comet.haltedAt && <HaltRing haltedAt={comet.haltedAt} nowTick={nowTick} />}

                  {/* Comet head: solid, the same color as the trail's own leading edge so the two
                      read as one continuous piece — no border to break that seam. Static at rest;
                      only blinks (once per second) while this ticker is selected. */}
                  <div
                    className={
                      !comet.isHalted && hoverSym === c.sym
                        ? "fr-signal w-3 h-3 rounded-full relative z-10"
                        : "w-3 h-3 rounded-full relative z-10"
                    }
                    style={{
                      background: comet.isHalted ? "#8fd6ff" : color,
                      boxShadow: comet.isHalted ? "0 0 3px #9fdcff" : `0 0 4px ${color}`,
                      animationDuration: "1s",
                    }}
                  />

                  {/* Selecting this ticker (from here or from the float-rotation section below)
                      sends a shockwave out of the comet, same idea as a planet's shockwave in the
                      gap-up galaxy — a ring expanding out of the highlighted point. */}
                  {!comet.isHalted && hoverSym === c.sym && (
                    <span
                      className="absolute rounded-full animate-ping"
                      style={{
                        // animate-ping's own keyframe animates `transform` (scale) — setting the
                        // centering via transform too would fight it (the animation wins, so the
                        // ring loses its offset and ends up mis-centered, growing from beside the
                        // comet instead of out of it). Centering via left/top in px sidesteps that
                        // entirely, leaving transform free for the animation alone.
                        left: "calc(50% - 6px)",
                        top: "calc(50% - 6px)",
                        width: 12,
                        height: 12,
                        border: `1.5px solid ${color}`,
                        pointerEvents: "none",
                      }}
                    />
                  )}

                  <AnimatePresence>{shattering.has(c.sym) && <ShatterBurst key="burst" />}</AnimatePresence>

                  {/* "HALTED" + elapsed-time label lives next to the comet (the ring itself now wraps
                      the head) — flips above the head instead of to the right once the comet is far
                      enough along the lane that there's no longer room on that side. */}
                  {comet.isHalted && comet.haltedAt && (
                    <div
                      className={
                        comet.progress > 0.65
                          ? "absolute left-1/2 -translate-x-1/2 bottom-full mb-1.5 z-20"
                          : "absolute left-full ml-2 top-1/2 -translate-y-1/2 z-20"
                      }
                    >
                      <HaltLabel haltedAt={comet.haltedAt} nowTick={nowTick} />
                    </div>
                  )}
                </div>
              </div>

              <div className="w-24 shrink-0 flex items-center justify-end gap-1.5 text-right">
                <span style={{ fontFamily: FONT_DATA, fontSize: 11, color: C.dim }}>{(comet.volume / 1e6).toFixed(1)}M</span>
              </div>
            </div>
          );
        })
      )}

      <FloatRotationBars comets={top} hoverSym={hoverSym} setHoverSym={setHoverSym} />
    </div>
  );
}

function sameComets(a: Comet[], b: Comet[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].sym !== b[i].sym ||
      a[i].volume !== b[i].volume ||
      a[i].isHalted !== b[i].isHalted ||
      a[i].haltedAt !== b[i].haltedAt ||
      a[i].floatRotation !== b[i].floatRotation
    )
      return false;
  }
  return true;
}

export const CometRace = memo(CometRaceImpl, (prev, next) => sameComets(prev.comets, next.comets));
