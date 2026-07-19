import { motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { AGENT_COLOR, AGENT_LABEL, C, FONT_DATA, FONT_DISPLAY } from "../theme.js";
import type { AgentId, AgentSummary, Candidate } from "../types.js";

const AGENT_ORDER: AgentId[] = ["rv-surge", "news-watch", "halt-tracker", "volume-tracker"];
const PLANET_SIZE = 190;
const HALF = PLANET_SIZE / 2;
const FIELD_HEIGHT = 480;
const ROAM_SPEED = 3; // px per 16.67ms frame-equivalent
const COLLISION_PAD = 8;
const EDGE_PAD = 16; // keeps the sphere's center this far clear of HALF so far-orbit moons never clip the container edge
const WALL = HALF + EDGE_PAD;

const MOON_R = 4.9;
const RIPPLE_MS = 700; // one-shot moon-level signal ripple lifetime
const IMPACT_DECAY_MS = 18 * 60 * 1000; // impact fades from full to none over ~18min since the last signal update

const MOON_PERIOD_MIN = 20;
const MOON_PERIOD_MAX = 45;
const GHOST_LAG_DEG = 8; // fixed angular lag per ghost, along the orbit arc
const GHOST_RADIUS_FACTORS = [0.6, 0.4, 0.25]; // of moon radius, ghost 1 -> 3
const GHOST_OPACITIES = [0.45, 0.25, 0.12];

const CHIP_GAP = 10; // px between moon edge and chip/connector edge
const CHIP_WIDTH_ESTIMATE = 180; // used only to decide whether the chip would overflow the container's right edge
const CHIP_BG = "#141B33";
const CHIP_BORDER = "#2A3352";
const CHIP_TEXT = "#E8ECFF";
const CHIP_SUBTEXT = "#8B93B8";
const CHIP_CONNECTOR = "#5A6390";

/** 1.0 (full moon) at signal time, lerping down to 0 (new moon) as the signal ages out. */
function impactFraction(elapsedMs: number): number {
  return 1 - Math.min(1, Math.max(0, elapsedMs / IMPACT_DECAY_MS));
}

/** Stable pseudo-random in [0,1) seeded by a string — same symbol always gets the same "random" values. */
function seededRandom(seed: string, salt: number): number {
  let h = salt;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return (h % 10000) / 10000;
}

function planetRadiusFor(score: number): number {
  return 22 + (score / 100) * 24;
}

/** Hot (high score) -> cold (low score) status scale. */
function planetColorFor(score: number): string {
  if (score >= 85) return C.critical;
  if (score >= 65) return C.serious;
  if (score >= 45) return C.warning;
  return C.faint;
}

function formatChipTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
}

/**
 * The single source of truth for every moon's position: phaseOffset + elapsed-time-over-period
 * gives an angle in degrees, which places the moon on its orbit circle via basic trig. Ghosts,
 * the ripple, and the hover chip all read their position from this same function/state — nothing
 * else is allowed to move a moon independently.
 */
function orbitAngleDeg(anchorAngle: number, anchorTime: number, periodSec: number, now: number, frozenAngle: number | null): number {
  if (frozenAngle != null) return frozenAngle;
  return anchorAngle + ((now - anchorTime) / 1000 / periodSec) * 360;
}
function orbitPoint(cx: number, cy: number, radius: number, angleDeg: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
}

interface PlanetHoverInfo {
  sym: string;
  price: number | null;
  score: number;
  flagCount: number;
}

interface MoonChipState {
  key: string;
  agentId: AgentId;
  metric: string | null;
  side: "right" | "left";
  x: number;
  y: number;
}

/**
 * Free-roaming physics: each planet drifts at a constant seeded velocity, bounces off the
 * container walls, and bounces off other planets on collision (simple elastic reflection along
 * the collision normal). Runs entirely via requestAnimationFrame writing `transform` directly to
 * each node's ref — deliberately bypassing React state for position so the sim can run at full
 * frame rate without triggering a re-render every tick.
 */
function usePlanetPhysics(items: { sym: string; collisionR: number }[]) {
  const containerRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const stateRef = useRef<Map<string, { x: number; y: number; vx: number; vy: number; collisionR: number }>>(new Map());
  const frozenRef = useRef<Set<string>>(new Set());
  const rafRef = useRef<number | null>(null);
  const itemsKey = items.map((it) => `${it.sym}:${it.collisionR.toFixed(0)}`).join(",");

  const registerNode = (sym: string, el: HTMLDivElement | null) => {
    if (el) nodesRef.current.set(sym, el);
    else nodesRef.current.delete(sym);
  };

  const getPosition = (sym: string): { x: number; y: number } | null => {
    const s = stateRef.current.get(sym);
    return s ? { x: s.x, y: s.y } : null;
  };

  // A planet whose moon is being hovered needs to hold perfectly still too — otherwise the
  // planet's own roam drift carries the "frozen" moon out from under a stationary real-world
  // cursor within a second or so, firing a genuine mouseleave and cancelling the hover on its own.
  const setFrozen = (sym: string, frozen: boolean) => {
    if (frozen) frozenRef.current.add(sym);
    else frozenRef.current.delete(sym);
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const state = stateRef.current;
    for (const key of [...state.keys()]) {
      if (!items.some((it) => it.sym === key)) state.delete(key);
    }
    const rect = container.getBoundingClientRect();
    const w = Math.max(rect.width, 240);
    const h = Math.max(rect.height, 240);
    items.forEach((it) => {
      const existing = state.get(it.sym);
      if (existing) {
        existing.collisionR = it.collisionR;
      } else {
        state.set(it.sym, {
          x: HALF + seededRandom(it.sym, 7) * Math.max(w - PLANET_SIZE, 10),
          y: HALF + seededRandom(it.sym, 8) * Math.max(h - PLANET_SIZE, 10),
          vx: (seededRandom(it.sym, 9) - 0.5) * ROAM_SPEED,
          vy: (seededRandom(it.sym, 10) - 0.5) * ROAM_SPEED,
          collisionR: it.collisionR,
        });
      }
    });

    let last = performance.now();
    function tick(t: number) {
      if (!container) return;
      const dt = Math.min((t - last) / 16.67, 2.5);
      last = t;
      const rect2 = container.getBoundingClientRect();
      const cw = rect2.width;
      const ch = rect2.height;
      const entries = [...state.entries()];

      for (const [sym, s] of entries) {
        if (frozenRef.current.has(sym)) continue;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.x < WALL) {
          s.x = WALL;
          s.vx = Math.abs(s.vx);
        }
        if (s.x > cw - WALL) {
          s.x = cw - WALL;
          s.vx = -Math.abs(s.vx);
        }
        if (s.y < WALL) {
          s.y = WALL;
          s.vy = Math.abs(s.vy);
        }
        if (s.y > ch - WALL) {
          s.y = ch - WALL;
          s.vy = -Math.abs(s.vy);
        }
      }

      for (let i = 0; i < entries.length; i++) {
        for (let j = i + 1; j < entries.length; j++) {
          const [, a] = entries[i];
          const [, b] = entries[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 0.001;
          const minDist = a.collisionR + b.collisionR - COLLISION_PAD;
          if (dist < minDist) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = minDist - dist;
            a.x -= (nx * overlap) / 2;
            a.y -= (ny * overlap) / 2;
            b.x += (nx * overlap) / 2;
            b.y += (ny * overlap) / 2;
            const avn = a.vx * nx + a.vy * ny;
            const bvn = b.vx * nx + b.vy * ny;
            a.vx += (bvn - avn) * nx;
            a.vy += (bvn - avn) * ny;
            b.vx += (avn - bvn) * nx;
            b.vy += (avn - bvn) * ny;
          }
        }
      }

      for (const [sym, s] of entries) {
        const el = nodesRef.current.get(sym);
        if (el) el.style.transform = `translate(${(s.x - HALF).toFixed(1)}px, ${(s.y - HALF).toFixed(1)}px)`;
      }
      rafRef.current = requestAnimationFrame(tick);
    }

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, [itemsKey]);

  return { containerRef, registerNode, getPosition, setFrozen };
}

/**
 * Tracks each moon's (ticker + agent) signal across polls so a genuinely new/changed metric can
 * (a) fire a one-shot ripple and (b) reset the "how long since this last updated" clock that
 * drives the moon's phase (its "impact" — fresher signals wax toward full, stale ones wane toward
 * new). There's no server-side signal timestamp to key off, so "first observed by this client" is
 * the best available proxy for freshness.
 */
function useMoonSignals(top: Candidate[], metricFor: (agentId: AgentId, sym: string) => string | null) {
  const prevMetricRef = useRef<Map<string, string | null>>(new Map());
  const lastSignalAtRef = useRef<Map<string, number>>(new Map());
  const isFirstRunRef = useRef(true);
  const [ripples, setRipples] = useState<Set<string>>(new Set());

  const dataKey = top
    .flatMap((c) => AGENT_ORDER.filter((a) => c.contributingAgents.includes(a)).map((a) => `${c.sym}:${a}:${metricFor(a, c.sym)}`))
    .join("|");

  useEffect(() => {
    const now = Date.now();
    const prevMetric = prevMetricRef.current;
    const lastSignalAt = lastSignalAtRef.current;
    const liveKeys = new Set<string>();
    const changed: string[] = [];

    for (const c of top) {
      for (const agentId of AGENT_ORDER) {
        if (!c.contributingAgents.includes(agentId)) continue;
        const key = `${c.sym}:${agentId}`;
        liveKeys.add(key);
        const metric = metricFor(agentId, c.sym);
        if (prevMetric.get(key) !== metric) {
          changed.push(key);
          lastSignalAt.set(key, now);
        }
        prevMetric.set(key, metric);
      }
    }

    for (const key of [...prevMetric.keys()]) {
      if (!liveKeys.has(key)) {
        prevMetric.delete(key);
        lastSignalAt.delete(key);
      }
    }

    // Don't ripple on initial mount — that would flash every moon at once instead of only
    // reacting to genuinely new signals as they arrive.
    const wasFirstRun = isFirstRunRef.current;
    isFirstRunRef.current = false;
    if (wasFirstRun || changed.length === 0) return;

    setRipples((prev) => {
      const next = new Set(prev);
      changed.forEach((k) => next.add(k));
      return next;
    });
    const timer = setTimeout(() => {
      setRipples((prev) => {
        const next = new Set(prev);
        changed.forEach((k) => next.delete(k));
        return next;
      });
    }, RIPPLE_MS);
    return () => clearTimeout(timer);
  }, [dataKey]);

  const impactFor = (key: string) => impactFraction(Date.now() - (lastSignalAtRef.current.get(key) ?? Date.now()));
  const lastSignalAtFor = (key: string) => lastSignalAtRef.current.get(key) ?? Date.now();

  return { ripples, impactFor, lastSignalAtFor };
}

/**
 * Drives every moon's orbital angle from ONE parametric function of elapsed time (see
 * orbitAngleDeg/orbitPoint above), and writes moon + ghost positions straight to the DOM every
 * frame via refs — no CSS keyframe is involved, so nothing can drift out of sync with this. A
 * moon can be frozen (hover) at its current angle and later resumed from exactly that angle, with
 * no jump: freezing snapshots the live angle; resuming re-anchors the clock to that snapshot.
 */
function useMoonOrbits(moons: { key: string; radius: number }[]) {
  const stateRef = useRef<Map<string, { anchorAngle: number; anchorTime: number; periodSec: number; frozenAngle: number | null }>>(new Map());
  const radiusRef = useRef<Map<string, number>>(new Map());
  const moonNodesRef = useRef<Map<string, SVGGElement>>(new Map());
  const ghostNodesRef = useRef<Map<string, (SVGCircleElement | null)[]>>(new Map());
  const rafRef = useRef<number | null>(null);

  const moonsKey = moons.map((m) => `${m.key}:${m.radius.toFixed(1)}`).join(",");

  const registerMoon = (key: string, el: SVGGElement | null) => {
    if (el) moonNodesRef.current.set(key, el);
    else moonNodesRef.current.delete(key);
  };
  const registerGhost = (key: string, gi: number, el: SVGCircleElement | null) => {
    let arr = ghostNodesRef.current.get(key);
    if (!arr) {
      arr = [];
      ghostNodesRef.current.set(key, arr);
    }
    arr[gi] = el;
  };

  useEffect(() => {
    const state = stateRef.current;
    const liveKeys = new Set(moons.map((m) => m.key));
    for (const key of [...state.keys()]) {
      if (!liveKeys.has(key)) {
        state.delete(key);
        radiusRef.current.delete(key);
        moonNodesRef.current.delete(key);
        ghostNodesRef.current.delete(key);
      }
    }
    for (const m of moons) {
      radiusRef.current.set(m.key, m.radius);
      if (!state.has(m.key)) {
        const periodSec = MOON_PERIOD_MIN + seededRandom(m.key, 201) * (MOON_PERIOD_MAX - MOON_PERIOD_MIN);
        const phaseOffsetDeg = seededRandom(m.key, 202) * 360;
        state.set(m.key, { anchorAngle: phaseOffsetDeg, anchorTime: performance.now(), periodSec, frozenAngle: null });
      }
    }
  }, [moonsKey]);

  useEffect(() => {
    function tick() {
      const now = performance.now();
      for (const [key, st] of stateRef.current) {
        const radius = radiusRef.current.get(key);
        if (radius == null) continue;
        const angleDeg = orbitAngleDeg(st.anchorAngle, st.anchorTime, st.periodSec, now, st.frozenAngle);

        const moonEl = moonNodesRef.current.get(key);
        if (moonEl) {
          const { x, y } = orbitPoint(HALF, HALF, radius, angleDeg);
          moonEl.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${angleDeg.toFixed(2)})`);
        }

        const ghosts = ghostNodesRef.current.get(key);
        if (ghosts) {
          for (let gi = 0; gi < GHOST_RADIUS_FACTORS.length; gi++) {
            const el = ghosts[gi];
            if (!el) continue;
            const gAngle = angleDeg - (gi + 1) * GHOST_LAG_DEG;
            const { x, y } = orbitPoint(HALF, HALF, radius, gAngle);
            el.setAttribute("cx", x.toFixed(2));
            el.setAttribute("cy", y.toFixed(2));
          }
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    }
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const freeze = (key: string) => {
    const st = stateRef.current.get(key);
    if (!st || st.frozenAngle != null) return;
    st.frozenAngle = orbitAngleDeg(st.anchorAngle, st.anchorTime, st.periodSec, performance.now(), null);
  };
  const unfreeze = (key: string) => {
    const st = stateRef.current.get(key);
    if (!st || st.frozenAngle == null) return;
    st.anchorAngle = st.frozenAngle;
    st.anchorTime = performance.now();
    st.frozenAngle = null;
  };
  const getAngle = (key: string): number => {
    const st = stateRef.current.get(key);
    if (!st) return 0;
    return orbitAngleDeg(st.anchorAngle, st.anchorTime, st.periodSec, performance.now(), st.frozenAngle);
  };

  return { registerMoon, registerGhost, freeze, unfreeze, getAngle };
}

function Planet({
  candidate,
  index,
  metricFor,
  onPlanetHover,
  onPlanetEnter,
  onPlanetLeave,
  ripples,
  impactFor,
  registerMoon,
  registerGhost,
  getAngle,
  onMoonEnter,
  onMoonLeave,
}: {
  candidate: Candidate;
  index: number;
  metricFor: (agentId: AgentId, sym: string) => string | null;
  onPlanetHover: (info: PlanetHoverInfo | null) => void;
  onPlanetEnter: (sym: string) => void;
  onPlanetLeave: (sym: string) => void;
  ripples: Set<string>;
  impactFor: (key: string) => number;
  registerMoon: (key: string, el: SVGGElement | null) => void;
  registerGhost: (key: string, gi: number, el: SVGCircleElement | null) => void;
  getAngle: (key: string) => number;
  onMoonEnter: (key: string, agentId: AgentId, metric: string | null) => void;
  onMoonLeave: (key: string) => void;
}) {
  const size = PLANET_SIZE;
  const cx = size / 2;
  const cy = size / 2;
  const planetR = planetRadiusFor(candidate.score);
  const color = planetColorFor(candidate.score);

  const orderedAgents = useMemo(
    () => AGENT_ORDER.filter((a) => candidate.contributingAgents.includes(a)),
    [candidate.contributingAgents]
  );
  // The shockwave should reach all the way out to the outermost orbit guide ring, not stop short.
  const outerRingR = orderedAgents.length > 0 ? planetR + 16 + (orderedAgents.length - 1) * 14 : planetR * 1.4;

  return (
    <motion.div
      className="w-full h-full"
      initial={{ opacity: 0, scale: 0.7 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3, delay: index * 0.05 }}
      onMouseLeave={() => {
        onPlanetHover(null);
        onPlanetLeave(candidate.sym);
      }}
    >
      <svg className="planet-svg" width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ overflow: "visible" }}>
        {/* orbit guide — one faded ring per contributing agent, tinted to the planet's own
            border color rather than a flat neutral, so it reads as "this planet's orbit" */}
        {orderedAgents.map((_, i) => (
          <circle key={i} cx={cx} cy={cy} r={planetR + 16 + i * 14} fill="none" stroke={color} strokeOpacity={0.22} strokeWidth={1} strokeDasharray="2 5" />
        ))}

        {/* shockwave — renders behind the halo layer, starts exactly at the planet's own border
            radius, expands all the way out to the outermost orbit ring, and thins as it grows. */}
        <circle
          cx={cx}
          cy={cy}
          r={planetR}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
          className="fr-shockwave"
          style={
            {
              animationDuration: `${2.4 + (index % 3) * 0.3}s`,
              animationDelay: `${index * 0.25}s`,
              "--wave-r0": planetR,
              "--wave-r1": outerRingR,
              "--wave-sw0": 1.5,
              "--wave-sw1": 0.25,
              "--wave-op": 0.5,
            } as React.CSSProperties
          }
        />

        <g
          className="fr-wobble"
          style={{ transformOrigin: `${cx}px ${cy}px`, cursor: "pointer", animationDuration: `${6 + index * 0.4}s` }}
          onMouseEnter={() => {
            onPlanetHover({ sym: candidate.sym, price: candidate.price, score: candidate.score, flagCount: candidate.contributingAgents.length });
            onPlanetEnter(candidate.sym);
          }}
        >
          {/* Layer 1 — halo: a single soft, wide ring hugging the body. Not a blur, not a
              drop-shadow, not a filled disc — just a wide low-opacity stroke. */}
          <circle cx={cx} cy={cy} r={planetR + 6} fill="none" stroke={color} strokeWidth={6} opacity={0.12} />
          {/* Layer 2 — body: dark tinted fill (opaque near-black base + a 12% tint) with a crisp,
              fully-opaque border. */}
          <circle cx={cx} cy={cy} r={planetR} fill="#0B1020" />
          <circle cx={cx} cy={cy} r={planetR} fill={color} opacity={0.12} />
          <circle cx={cx} cy={cy} r={planetR} fill="none" stroke={color} strokeWidth={1.5} />
          {/* Layer 3 — ticker symbol and score share the exact same spot, crossfading — staggered
              per planet so they don't all flip in unison. */}
          <text
            className="fr-textswap-a"
            x={cx}
            y={cy}
            textAnchor="middle"
            dominantBaseline="central"
            fontFamily={FONT_DISPLAY}
            fontWeight={700}
            fontSize={planetR * 0.4}
            fill={color}
            style={{ animationDuration: "6s", animationDelay: `${-(index % 4) * 1.5}s` }}
          >
            {candidate.sym}
          </text>
          <text
            className="fr-textswap-b"
            x={cx}
            y={cy}
            textAnchor="middle"
            dominantBaseline="central"
            fontFamily={FONT_DISPLAY}
            fontWeight={700}
            fontSize={planetR * 0.62}
            fill={color}
            style={{ animationDuration: "6s", animationDelay: `${-(index % 4) * 1.5}s` }}
          >
            {candidate.score}
          </text>
        </g>

        {orderedAgents.map((agentId, i) => {
          const radius = planetR + 16 + i * 14;
          const key = `${candidate.sym}:${agentId}`;
          const metric = metricFor(agentId, candidate.sym);
          const moonColor = AGENT_COLOR[agentId];
          const crescentClipId = `moon-crescent-${candidate.sym}-${agentId}`;
          // Moon phase: how much of the disc is lit tracks this signal's impact — a fresh signal
          // reads as a full moon, a stale one wanes back toward new. The lit disc and the shadow
          // disc share the same radius, so sliding the shadow's offset from 0 (fully overlapping
          // the lit disc -> new moon) to 2*MOON_R (fully clear of it -> full moon) sweeps through
          // an accurate crescent/half/gibbous progression, with the lit limb always emerging from
          // the inward (-x, planet-facing) side first.
          const litFraction = impactFor(key);
          const shadowOffset = litFraction * 2 * MOON_R;

          // Initial paint before the orbit rAF loop takes over on the first frame — same phase
          // formula the orbit hook uses, so there's no jump from a wrong default position.
          const initialAngle = seededRandom(key, 202) * 360;
          const initialPos = orbitPoint(cx, cy, radius, initialAngle);
          const initialTransform = `translate(${initialPos.x.toFixed(2)} ${initialPos.y.toFixed(2)}) rotate(${initialAngle.toFixed(2)})`;

          const rippleAngle = ripples.has(key) ? getAngle(key) : 0;
          const ripplePos = ripples.has(key) ? orbitPoint(cx, cy, radius, rippleAngle) : null;

          return (
            <g key={agentId}>
              {/* Trailing ghosts: plain circles sitting ON the orbit circle, a fixed angular lag
                  behind the moon (opposite its direction of travel) — no border, no glow, no
                  crescent, just a shrinking/fading copy of the same parametric position. */}
              {GHOST_RADIUS_FACTORS.map((factor, gi) => {
                const gAngle = initialAngle - (gi + 1) * GHOST_LAG_DEG;
                const gPos = orbitPoint(cx, cy, radius, gAngle);
                return (
                  <circle
                    key={gi}
                    ref={(el) => registerGhost(key, gi, el)}
                    cx={gPos.x}
                    cy={gPos.y}
                    r={MOON_R * factor}
                    fill={moonColor}
                    opacity={GHOST_OPACITIES[gi]}
                    style={{ pointerEvents: "none" }}
                  />
                );
              })}

              {/* Moon: a real lunar-phase render — the shadow disc slides from fully covering the
                  lit disc (new moon) to fully clear of it (full moon) as this signal's impact
                  fades in or out, always uncovering from the planet-facing side first (the
                  wrapping g's rotation matches its own orbital angle, so the local -x "toward
                  center" direction always points at the planet regardless of where it is on the
                  orbit). No glow, no blink — the slow drift, its trail, and the phase itself are
                  the only signals. */}
              <g
                ref={(el) => registerMoon(key, el)}
                transform={initialTransform}
                style={{ cursor: "pointer" }}
                onMouseEnter={() => onMoonEnter(key, agentId, metric)}
                onMouseLeave={() => onMoonLeave(key)}
              >
                <clipPath id={crescentClipId}>
                  <circle cx={0} cy={0} r={MOON_R} />
                </clipPath>
                <g clipPath={`url(#${crescentClipId})`}>
                  <circle cx={0} cy={0} r={MOON_R} fill={moonColor} />
                  <circle cx={shadowOffset} cy={0} r={MOON_R} fill={C.panelUp} />
                </g>
                <circle cx={0} cy={0} r={MOON_R} fill="none" stroke={moonColor} strokeWidth={0.6} />
              </g>

              {ripplePos && (
                <motion.circle
                  cx={ripplePos.x}
                  cy={ripplePos.y}
                  r={MOON_R}
                  fill="none"
                  stroke={moonColor}
                  strokeWidth={1.5}
                  initial={{ opacity: 0.5, scale: 1 }}
                  animate={{ opacity: 0, scale: 3 }}
                  transition={{ duration: 0.7, ease: "easeOut" }}
                  style={{ transformOrigin: `${ripplePos.x}px ${ripplePos.y}px`, pointerEvents: "none" }}
                />
              )}
            </g>
          );
        })}
      </svg>
    </motion.div>
  );
}

export function PlanetField({ candidates, agents }: { candidates: Candidate[]; agents: AgentSummary[] }) {
  const [planetHover, setPlanetHover] = useState<PlanetHoverInfo | null>(null);
  const [moonChip, setMoonChip] = useState<MoonChipState | null>(null);

  const metricFor = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agents) {
      for (const f of a.flagged) map.set(`${a.id}:${f.sym}`, f.metric);
    }
    return (agentId: AgentId, sym: string) => map.get(`${agentId}:${sym}`) ?? null;
  }, [agents]);

  const top = candidates.slice(0, 8);
  const { ripples, impactFor, lastSignalAtFor } = useMoonSignals(top, metricFor);

  const moonDescriptors = useMemo(() => {
    const list: { key: string; sym: string; radius: number }[] = [];
    for (const c of top) {
      const orderedAgents = AGENT_ORDER.filter((a) => c.contributingAgents.includes(a));
      const planetR = planetRadiusFor(c.score);
      orderedAgents.forEach((agentId, i) => {
        list.push({ key: `${c.sym}:${agentId}`, sym: c.sym, radius: planetR + 16 + i * 14 });
      });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [top.map((c) => `${c.sym}:${c.score}:${c.contributingAgents.join(",")}`).join("|")]);

  const orbits = useMoonOrbits(moonDescriptors);

  const physicsItems = useMemo(
    () => top.map((c) => ({ sym: c.sym, collisionR: planetRadiusFor(c.score) + 42 })),
    [top.map((c) => `${c.sym}:${c.score}`).join(",")]
  );
  const { containerRef, registerNode, getPosition, setFrozen } = usePlanetPhysics(physicsItems);

  const handleMoonEnter = (key: string, agentId: AgentId, sym: string, metric: string | null) => {
    orbits.freeze(key);
    setFrozen(sym, true);
    const planetPos = getPosition(sym);
    let x = 0;
    let y = 0;
    let side: "right" | "left" = "right";
    if (planetPos) {
      const angleDeg = orbits.getAngle(key);
      const radius = moonDescriptors.find((m) => m.key === key)?.radius ?? 0;
      const pos = orbitPoint(planetPos.x, planetPos.y, radius, angleDeg);
      x = pos.x;
      y = pos.y;
      const containerWidth = containerRef.current?.getBoundingClientRect().width ?? Infinity;
      side = x + MOON_R + CHIP_GAP + CHIP_WIDTH_ESTIMATE > containerWidth ? "left" : "right";
    }
    setMoonChip({ key, agentId, metric, side, x, y });
  };
  const handleMoonLeave = (key: string, sym: string) => {
    orbits.unfreeze(key);
    setFrozen(sym, false);
    setMoonChip((prev) => (prev && prev.key === key ? null : prev));
  };

  // Hovering the planet body itself freezes the whole system exactly like hovering one of its
  // moons does — the planet's own roam physics plus every one of its moons' orbits.
  const handlePlanetEnter = (sym: string) => {
    setFrozen(sym, true);
    for (const m of moonDescriptors) {
      if (m.sym === sym) orbits.freeze(m.key);
    }
  };
  const handlePlanetLeave = (sym: string) => {
    setFrozen(sym, false);
    for (const m of moonDescriptors) {
      if (m.sym === sym) orbits.unfreeze(m.key);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
        <div className="flex items-center gap-2 flex-wrap">
          {AGENT_ORDER.map((id) => (
            <span
              key={id}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-full"
              style={{ fontFamily: FONT_DATA, color: AGENT_COLOR[id], border: `1px solid ${AGENT_COLOR[id]}55`, background: `${AGENT_COLOR[id]}12` }}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: AGENT_COLOR[id] }} />
              {AGENT_LABEL[id]}
            </span>
          ))}
        </div>
        <span className="text-xs" style={{ fontFamily: FONT_DATA, color: C.faint }}>
          score at planet center · hover a moon to freeze &amp; read
        </span>
      </div>

      {top.length === 0 ? (
        <div className="text-sm py-8 text-center" style={{ color: C.faint, fontFamily: FONT_DATA }}>
          No agent has flagged a candidate yet this cycle.
        </div>
      ) : (
        <div className="relative" style={{ height: FIELD_HEIGHT }}>
          <div ref={containerRef} className="absolute inset-0 rounded-lg overflow-hidden">
            {top.map((c, i) => (
              <div
                key={c.sym}
                ref={(el) => registerNode(c.sym, el)}
                className="absolute"
                style={{ left: 0, top: 0, width: PLANET_SIZE, height: PLANET_SIZE }}
              >
                <Planet
                  candidate={c}
                  index={i}
                  metricFor={metricFor}
                  onPlanetHover={setPlanetHover}
                  onPlanetEnter={handlePlanetEnter}
                  onPlanetLeave={handlePlanetLeave}
                  ripples={ripples}
                  impactFor={impactFor}
                  registerMoon={orbits.registerMoon}
                  registerGhost={orbits.registerGhost}
                  getAngle={orbits.getAngle}
                  onMoonEnter={(key, agentId, metric) => handleMoonEnter(key, agentId, c.sym, metric)}
                  onMoonLeave={(key) => handleMoonLeave(key, c.sym)}
                />
              </div>
            ))}
          </div>

          {/* Hover detail chip — a top-level layer, sibling to the (clipped) planets layer above,
              so it can never be clipped by that layer's overflow-hidden (which exists to keep the
              free-roaming planets visually contained within the panel). */}
          {moonChip && (
            <div className="absolute pointer-events-none" style={{ left: moonChip.x, top: moonChip.y, zIndex: 40 }}>
              <div
                className="absolute"
                style={{
                  top: -0.25,
                  width: CHIP_GAP,
                  height: 0.5,
                  background: CHIP_CONNECTOR,
                  ...(moonChip.side === "right" ? { left: MOON_R } : { right: MOON_R }),
                }}
              />
              <div
                className="absolute"
                style={{
                  top: "50%",
                  transform: "translateY(-50%)",
                  minWidth: 140,
                  maxWidth: 220,
                  background: CHIP_BG,
                  border: `1px solid ${CHIP_BORDER}`,
                  borderRadius: 8,
                  padding: "8px 12px",
                  fontFamily: FONT_DATA,
                  ...(moonChip.side === "right" ? { left: MOON_R + CHIP_GAP } : { right: MOON_R + CHIP_GAP }),
                }}
              >
                <div className="flex items-center gap-1.5" style={{ fontSize: 12, color: CHIP_TEXT }}>
                  <span style={{ width: 3, height: 3, borderRadius: "50%", background: AGENT_COLOR[moonChip.agentId], flexShrink: 0 }} />
                  {AGENT_LABEL[moonChip.agentId]}
                </div>
                <div style={{ fontSize: 11, color: CHIP_SUBTEXT, marginTop: 3 }}>
                  {moonChip.metric ?? "—"} · {formatChipTime(lastSignalAtFor(moonChip.key))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-2 h-14 flex items-center">
        {planetHover && (
          <div
            className="px-4 py-2.5 flex items-center gap-3 text-sm"
            style={{ background: C.panelUp, border: `1px solid ${C.line}`, borderRadius: 8, fontFamily: FONT_DATA }}
          >
            <span className="font-bold" style={{ fontFamily: FONT_DISPLAY, fontSize: 16, color: C.text }}>
              {planetHover.sym}
            </span>
            <span style={{ color: C.dim }}>{planetHover.price != null ? `$${planetHover.price.toFixed(2)}` : "-"}</span>
            <span style={{ color: C.faint }}>·</span>
            <span style={{ color: C.dim }}>score {planetHover.score}</span>
            <span style={{ color: C.faint }}>·</span>
            <span style={{ color: C.dim }}>flagged by {planetHover.flagCount}</span>
          </div>
        )}
      </div>
    </div>
  );
}
