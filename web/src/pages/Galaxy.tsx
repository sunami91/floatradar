import { FlaskConical, Loader2, Maximize2, Newspaper, OctagonPause, Plus, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { addTicker, fetchGalaxy } from "../api.js";
import { GalaxyScene, type SceneSystem } from "../components/GalaxyScene.js";
import { buildDemoGalaxy } from "../galaxyDemo.js";
import { SPREAD_R, systemPoint } from "../galaxyGeometry.js";
import { C, FONT_DATA, FONT_DISPLAY, SEQUENTIAL_BLUE } from "../theme.js";
import type { GalaxySnapshot, Star, StarSystem } from "../types.js";

/** Zoom thresholds. Below PLANETS a sector is just its sun; above MOONS, news appears. */
const LOD_PLANETS = 0.9;
const LOD_MOONS = 3.2;
const MIN_ZOOM = 0.06;
const MAX_ZOOM = 14;

const REFRESH_MS = 30_000;

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

interface PlacedPlanet {
  star: Star;
  orbitR: number;
  r: number;
  period: number;
  phase: number;
}

interface PlacedSystem {
  system: StarSystem;
  x: number;
  y: number;
  starR: number;
  extent: number;
  planets: PlacedPlanet[];
}

/**
 * Each sector is its own star system, scattered through deep space: a sun with
 * its tickers as planets on concentric orbits, and each ticker's news as moons.
 *
 * Orbits use sqrt spacing so a 50-ticker sector stays compact rather than
 * sprawling into its neighbours; periods grow with radius (loosely Keplerian)
 * so inner planets visibly lead outer ones.
 *
 * Pure function of rank + symbol, so refreshes never reshuffle the map.
 */
function layout(systems: StarSystem[]): PlacedSystem[] {
  return systems.map((system, i) => {
    const { x, y } = systemPoint(i);

    const planets: PlacedPlanet[] = system.stars.map((star, j) => {
      const orbitR = 62 + Math.sqrt(j + 1) * 44;
      return {
        star,
        orbitR,
        r: 5.5 + (star.heat / 100) * 9,
        period: 26 + orbitR * 0.12,
        phase: hash01(star.sym),
      };
    });

    const extent = planets.length ? Math.max(...planets.map((p) => p.orbitR)) : 100;
    return {
      system,
      x,
      y,
      // Sun size encodes how many tickers the sector holds — that's why the
      // count is no longer written under the label. sqrt keeps a 50-ticker
      // sector from dwarfing a 3-ticker one entirely, while a small constant
      // term leaves enough spread to read at a glance (~3.5x across the range).
      starR: 9 + Math.sqrt(system.stars.length) * 6,
      extent,
      planets,
    };
  });
}

/** Planet colour = state, not identity: tag drives it, heat modulates cool ones. */
function planetColor(star: Star): string {
  if (star.excluded) return "#5b6577";
  if (star.tag === "BLAZING") return C.critical;
  if (star.tag === "HOT") return C.serious;
  const idx = Math.min(SEQUENTIAL_BLUE.length - 1, Math.floor((star.heat / 100) * SEQUENTIAL_BLUE.length));
  return SEQUENTIAL_BLUE[SEQUENTIAL_BLUE.length - 1 - idx];
}

function fmtPrice(p: number | null): string {
  return p == null ? "—" : `$${p.toFixed(2)}`;
}
function fmtPct(p: number | null): string {
  return p == null ? "—" : `${p >= 0 ? "+" : ""}${p.toFixed(2)}%`;
}
function fmtAge(min: number): string {
  if (min < 60) return `${Math.round(min)}m ago`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

export function Galaxy() {
  const [snap, setSnap] = useState<GalaxySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Star | null>(null);
  const [query, setQuery] = useState("");
  const [addSym, setAddSym] = useState("");
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** Dev-only: swap the live feed for a fixture that drives every visual state. */
  const [demo, setDemo] = useState(false);

  const boxRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 0.6 });
  const dragRef = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ w: width, h: height });
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  const load = useCallback(() => {
    // In demo mode nothing is fetched at all — no request goes out, so there's
    // no way for synthetic and live data to interleave.
    if (demo) {
      setSnap(buildDemoGalaxy());
      setError(null);
      return Promise.resolve();
    }
    return fetchGalaxy()
      .then((d) => {
        setSnap(d);
        setError(null);
      })
      .catch((e) => setError(String(e)));
  }, [demo]);

  useEffect(() => {
    load();
    if (demo) return; // fixture is static; nothing to poll for
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load, demo]);

  const placed = useMemo(() => (snap ? layout(snap.systems) : []), [snap]);

  useEffect(() => {
    if (!selected || !snap) return;
    const next = snap.systems.flatMap((s) => s.stars).find((s) => s.sym === selected.sym);
    if (next && next !== selected) setSelected(next);
  }, [snap]); // eslint-disable-line react-hooks/exhaustive-deps

  const zoomAt = useCallback((clientX: number, clientY: number, factor: number) => {
    const box = boxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const cx = clientX - rect.left - rect.width / 2;
    const cy = clientY - rect.top - rect.height / 2;
    setView((v) => {
      const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.k * factor));
      const scale = k / v.k;
      return { k, x: cx - (cx - v.x) * scale, y: cy - (cy - v.y) * scale };
    });
  }, []);

  /** Eased camera tween — a hard cut between two points in space is disorienting. */
  const tweenRef = useRef<number | null>(null);
  const flyTo = useCallback((x: number, y: number, k: number, ms = 900) => {
    if (tweenRef.current !== null) cancelAnimationFrame(tweenRef.current);
    const target = { x: -x * k, y: -y * k, k };

    setView((from) => {
      const start = performance.now();
      const step = (t: number) => {
        const p = Math.min(1, (t - start) / ms);
        const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        // Zoom interpolates geometrically; linear zoom rushes the approach.
        setView({
          x: from.x + (target.x - from.x) * e,
          y: from.y + (target.y - from.y) * e,
          k: from.k * Math.pow(target.k / from.k, e),
        });
        if (p < 1) tweenRef.current = requestAnimationFrame(step);
        else tweenRef.current = null;
      };
      tweenRef.current = requestAnimationFrame(step);
      return from;
    });
  }, []);

  useEffect(
    () => () => {
      if (tweenRef.current !== null) cancelAnimationFrame(tweenRef.current);
    },
    []
  );

  const fitZoom = useCallback(() => {
    if (!size.w || !size.h) return 0.6;
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min(size.w, size.h) / 2 / (SPREAD_R * 1.15)));
  }, [size]);

  const resetView = useCallback(() => {
    if (tweenRef.current !== null) cancelAnimationFrame(tweenRef.current);
    setView({ x: 0, y: 0, k: fitZoom() });
  }, [fitZoom]);

  const framedRef = useRef(false);
  useEffect(() => {
    if (framedRef.current || !placed.length || !size.w) return;
    framedRef.current = true;
    setView({ x: 0, y: 0, k: fitZoom() });
  }, [placed, size, fitZoom]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      dragRef.current = { px: e.clientX, py: e.clientY, ox: view.x, oy: view.y };
    },
    [view.x, view.y]
  );
  const onPointerMove = useCallback((e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    setView((v) => ({ ...v, x: d.ox + (e.clientX - d.px), y: d.oy + (e.clientY - d.py) }));
  }, []);
  const onPointerUp = useCallback(() => {
    dragRef.current = null;
  }, []);

  const findPlanet = useCallback(
    (sym: string) => {
      for (const ps of placed) {
        const planet = ps.planets.find((p) => p.star.sym === sym);
        if (planet) return { ps, planet };
      }
      return null;
    },
    [placed]
  );

  /**
   * Search flies to the ticker's system first, then frames its orbit — so you
   * see which sector it belongs to on the way rather than being teleported.
   * The planet is in motion, so its orbit (not a fixed point) is the target.
   */
  const flyToTicker = useCallback(
    (sym: string) => {
      const found = findPlanet(sym);
      if (!found) return false;
      const { ps, planet } = found;
      setSelected(planet.star);
      const orbitZoom = Math.min(6, Math.max(1.1, (Math.min(size.w, size.h) * 0.85) / (2 * planet.orbitR)));
      flyTo(ps.x, ps.y, Math.max(1.1, LOD_PLANETS + 0.3), 650);
      window.setTimeout(() => flyTo(ps.x, ps.y, orbitZoom, 850), 700);
      return true;
    },
    [findPlanet, flyTo, size]
  );

  const onSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim().toUpperCase();
    if (!q) return;
    setNotice(null);
    if (!flyToTicker(q)) setNotice(`${q} isn't on the map — add it below to start tracking it`);
  };

  const onAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const sym = addSym.trim().toUpperCase();
    if (!sym || adding) return;
    if (demo) {
      // The add would hit the real server but the fixture would never show it —
      // silently doing nothing would look like a broken button.
      setNotice("turn off dummy data to add a ticker — the fixture is static");
      return;
    }

    setAdding(true);
    setNotice(null);
    try {
      const res = await addTicker(sym);
      if (!res.ok) {
        setNotice(`couldn't add ${sym} — ${res.reason ?? "unknown error"}`);
        return;
      }
      setAddSym("");
      setNotice(res.sector ? `added ${res.sym} to ${res.sector}` : `added ${res.sym} — sector pending`);
      await load();
      setQuery(res.sym);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "add failed");
    } finally {
      setAdding(false);
    }
  };

  const showPlanets = view.k >= LOD_PLANETS;
  const showMoons = view.k >= LOD_MOONS;

  const sceneSystems = useMemo<SceneSystem[]>(
    () =>
      placed.map((ps) => ({
        sector: ps.system.sector,
        x: ps.x,
        y: ps.y,
        starR: ps.starR,
        peakHeat: ps.system.peakHeat,
        hotCount: ps.system.hotCount,
        blazingCount: ps.system.blazingCount,
        tickerCount: ps.system.stars.length,
        planets: ps.planets.map((p) => ({
          sym: p.star.sym,
          orbitR: p.orbitR,
          r: p.r,
          period: p.period,
          phase: p.phase,
          color: planetColor(p.star),
          excluded: p.star.excluded,
          halted: p.star.halted,
          moons: p.star.moons.map((_, mi) => ({
            orbitR: p.r * 2.4 + mi * p.r * 0.9,
            period: 7 + hash01(p.star.sym + "m" + mi) * 6,
            phase: hash01(p.star.sym + "p" + mi),
            r: Math.max(1.4, p.r * 0.28),
          })),
        })),
      })),
    [placed]
  );

  const onPickPlanet = useCallback(
    (sym: string) => {
      const found = findPlanet(sym);
      if (found) setSelected(found.planet.star);
    },
    [findPlanet]
  );

  const onPickSystem = useCallback(
    (sector: string) => {
      const ps = placed.find((p) => p.system.sector === sector);
      if (ps) flyTo(ps.x, ps.y, Math.max(view.k, 2.2));
    },
    [placed, flyTo, view.k]
  );

  const totalStars = snap?.systems.reduce((n, s) => n + s.stars.length, 0) ?? 0;

  /**
   * Sectors ranked by how much they need looking at. Colour and size alone
   * still require scanning the whole map; this says it outright.
   *
   * Falls back to the top three by peak heat when nothing has crossed HOT, and
   * labels itself as "quietest first" in that case so a calm market never reads
   * as an alert list.
   */
  const attention = useMemo(() => {
    const scored = placed
      .map((ps) => ({
        ps,
        blazing: ps.system.blazingCount,
        hot: ps.system.hotCount,
        peak: ps.system.peakHeat,
      }))
      .sort((a, b) => b.blazing - a.blazing || b.hot - a.hot || b.peak - a.peak);

    const live = scored.filter((s) => s.blazing > 0 || s.hot > 0);
    return { rows: live.length ? live : scored.slice(0, 3), live: live.length > 0 };
  }, [placed]);

  return (
    <div
      className="flex flex-col gap-3"
      style={{ position: "relative", zIndex: 1, height: "calc(100vh - 168px)", minHeight: 460 }}
    >
      <div className="flex items-center gap-3 flex-wrap">
        <div>
          <div className="text-xl font-bold tracking-wide" style={{ fontFamily: FONT_DISPLAY }}>
            GALAXY <span style={{ color: C.brand }}>MAP</span>
          </div>
          <div className="text-xs" style={{ fontFamily: FONT_DATA, color: C.dim }}>
            {snap ? `${snap.systems.length} systems · ${totalStars} tickers · scroll to zoom, drag to pan` : "charting…"}
          </div>
        </div>

        <div className="flex items-center gap-2 ml-auto flex-wrap">
          <form onSubmit={onSearch} className="flex items-center gap-2">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg" style={{ background: C.panel, border: `1px solid ${C.line}` }}>
              <Search size={14} color={C.faint} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="find ticker"
                className="bg-transparent outline-none text-sm w-24"
                style={{ fontFamily: FONT_DATA, color: C.text }}
              />
            </div>
          </form>

          <form onSubmit={onAdd} className="flex items-center gap-2">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg" style={{ background: C.panel, border: `1px solid ${C.line}` }}>
              <Plus size={14} color={C.faint} />
              <input
                value={addSym}
                onChange={(e) => setAddSym(e.target.value)}
                placeholder="add ticker"
                className="bg-transparent outline-none text-sm w-24"
                style={{ fontFamily: FONT_DATA, color: C.text }}
              />
            </div>
            <button
              type="submit"
              disabled={adding || !addSym.trim()}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm disabled:opacity-40"
              style={{ fontFamily: FONT_DATA, color: C.brand, background: `${C.brand}18`, border: `1px solid ${C.brand}55` }}
            >
              {adding ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} add
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setDemo((d) => !d);
              setSelected(null);
              setNotice(null);
            }}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm hover:bg-white/5"
            style={{
              fontFamily: FONT_DATA,
              color: demo ? C.warning : C.dim,
              background: demo ? `${C.warning}1E` : C.panel,
              border: `1px solid ${demo ? `${C.warning}77` : C.line}`,
            }}
            title="Dev only — replaces the live feed with a fixture that drives every visual state"
          >
            <FlaskConical size={14} /> dummy data{demo ? " · on" : ""}
          </button>

          <button
            type="button"
            onClick={resetView}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm hover:bg-white/5"
            style={{ fontFamily: FONT_DATA, color: C.dim, background: C.panel, border: `1px solid ${C.line}` }}
          >
            <Maximize2 size={14} /> reset
          </button>
        </div>
      </div>

      {demo && (
        // Deliberately loud and always visible while active: synthetic prices
        // and headlines must never be mistaken for a live reading.
        <div
          className="px-3 py-2 rounded-lg text-sm flex items-center gap-2"
          style={{
            fontFamily: FONT_DATA,
            color: C.warning,
            background: `${C.warning}1A`,
            border: `1px solid ${C.warning}66`,
          }}
        >
          <FlaskConical size={14} />
          DUMMY DATA — synthetic fixture, not live market data. Symbols are fake (Z-prefixed) and headlines are
          placeholders.
        </div>
      )}

      {(error || notice) && (
        <div
          className="px-3 py-2 rounded-lg text-sm"
          style={{
            fontFamily: FONT_DATA,
            color: error ? C.critical : C.dim,
            background: error ? `${C.critical}18` : C.panel,
            border: `1px solid ${error ? `${C.critical}44` : C.line}`,
          }}
        >
          {error ?? notice}
        </div>
      )}

      <div className="flex-1 flex gap-3 min-h-0">
        <div
          ref={boxRef}
          className="flex-1 rounded-xl overflow-hidden relative"
          // Translucent, not opaque: the Shell's GalaxyBackdrop (aurora, star
          // layers and occasional shooting stars) sits behind and reads through.
          style={{ background: "rgba(2,4,13,0.40)", border: `1px solid ${C.line}`, minHeight: 480 }}
        >
          <GalaxyScene
            systems={sceneSystems}
            view={view}
            size={size}
            selectedSym={selected?.sym ?? null}
            showPlanets={showPlanets}
            showMoons={showMoons}
            onPickPlanet={onPickPlanet}
            onPickSystem={onPickSystem}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onWheelZoom={zoomAt}
          />

          {!snap && (
            <div
              className="absolute inset-0 flex items-center justify-center gap-2 text-sm pointer-events-none"
              style={{ fontFamily: FONT_DATA, color: C.dim }}
            >
              <Loader2 size={16} className="animate-spin" /> charting the galaxy…
            </div>
          )}

          {snap && snap.systems.length === 0 && (
            <div
              className="absolute inset-0 flex items-center justify-center text-sm pointer-events-none"
              style={{ fontFamily: FONT_DATA, color: C.dim }}
            >
              no tickers in today's watch set yet — add one above, or wait for the scanner
            </div>
          )}

          {attention.rows.length > 0 && (
            <div
              className="absolute top-3 left-3 rounded-lg overflow-hidden"
              style={{ background: `${C.panel}E0`, border: `1px solid ${C.line}`, minWidth: 190 }}
            >
              <div
                className="px-3 py-1.5 text-xs uppercase tracking-wider"
                style={{ fontFamily: FONT_DATA, color: attention.live ? C.serious : C.faint, borderBottom: `1px solid ${C.line}` }}
              >
                {attention.live ? "needs attention" : "most active (all quiet)"}
              </div>
              {attention.rows.map(({ ps, blazing, hot, peak }) => (
                <button
                  key={ps.system.sector}
                  onClick={() => flyTo(ps.x, ps.y, Math.max(view.k, 2.2))}
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-white/5"
                  style={{ fontFamily: FONT_DATA, color: C.text }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 9,
                      background: blazing > 0 ? "#c23bff" : hot > 0 ? "#ff6a2c" : C.brand,
                      flexShrink: 0,
                    }}
                  />
                  <span className="flex-1 text-left truncate">{ps.system.sector}</span>
                  <span style={{ color: C.dim }}>
                    {blazing > 0 ? `${blazing}★` : hot > 0 ? `${hot} hot` : `heat ${peak}`}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div
            className="absolute bottom-3 left-3 px-3 py-2 rounded-lg text-xs flex flex-col gap-1.5 pointer-events-none"
            style={{ fontFamily: FONT_DATA, color: C.dim, background: `${C.panel}D0`, border: `1px solid ${C.line}` }}
          >
            <div>
              zoom {view.k.toFixed(2)}× · {showMoons ? "news moons" : showPlanets ? "planets" : "systems"}
            </div>
            <div className="flex items-center gap-3">
              <Swatch color="#c23bff" label="supernova · blazing" />
              <Swatch color="#ff6a2c" label="flaring · hot" />
              <Swatch color="#ffb457" label="warm" />
              <Swatch color="#3fc6e8" label="quiet" />
            </div>
          </div>
        </div>

        {selected && (
          <div
            className="w-72 shrink-0 rounded-xl p-4 flex flex-col gap-3 overflow-auto"
            style={{ background: C.panel, border: `1px solid ${C.line}` }}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-lg font-bold" style={{ fontFamily: FONT_DISPLAY, color: C.text }}>
                  {selected.sym}
                </div>
                <div className="text-xs" style={{ fontFamily: FONT_DATA, color: C.dim }}>
                  {fmtPrice(selected.price)} · {fmtPct(selected.changePct)}
                </div>
              </div>
              <button onClick={() => setSelected(null)} className="text-xs px-2 py-1 rounded hover:bg-white/5" style={{ color: C.faint }}>
                ✕
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Chip label={selected.tag} color={selected.tag === "BLAZING" ? C.critical : selected.tag === "HOT" ? C.serious : C.brand} />
              <Chip label={`heat ${selected.heat}`} color={C.brand} />
              <Chip label={`RV ${selected.rv}x`} color={C.brand} />
              <Chip label={`⚡${selected.volatility}`} color={C.warning} />
              {selected.halted && <Chip label="HALTED" color={C.warning} icon={<OctagonPause size={11} />} />}
            </div>

            <Row label="float" value={selected.floatUnknown ? "unverified" : selected.floatM != null ? `${selected.floatM.toFixed(2)}M` : "—"} />
            {selected.excluded && <Row label="filtered" value={selected.excludeReason ?? "—"} />}

            <div className="pt-1">
              <div className="text-xs mb-2 flex items-center gap-1.5" style={{ fontFamily: FONT_DATA, color: C.dim }}>
                <Newspaper size={12} /> news moons
              </div>
              {selected.moons.length === 0 ? (
                <div className="text-xs" style={{ fontFamily: FONT_DATA, color: C.faint }}>
                  no headlines cached for this ticker
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {selected.moons.map((m, i) => (
                    <a
                      key={i}
                      href={m.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block p-2 rounded-lg hover:bg-white/5"
                      style={{ border: `1px solid ${C.line}` }}
                    >
                      <div className="text-xs leading-snug" style={{ fontFamily: FONT_DATA, color: C.text }}>
                        {m.headline}
                      </div>
                      <div className="text-xs mt-1" style={{ fontFamily: FONT_DATA, color: C.faint }}>
                        {fmtAge(m.ageMin)}
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span style={{ width: 8, height: 8, borderRadius: 9, background: color, display: "inline-block" }} />
      {label}
    </span>
  );
}

function Chip({ label, color, icon }: { label: string; color: string; icon?: React.ReactNode }) {
  return (
    <span
      className="px-2 py-0.5 rounded text-xs flex items-center gap-1"
      style={{ fontFamily: FONT_DATA, color, background: `${color}1E`, border: `1px solid ${color}55` }}
    >
      {icon}
      {label}
    </span>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 text-xs" style={{ fontFamily: FONT_DATA }}>
      <span style={{ color: C.faint }}>{label}</span>
      <span style={{ color: C.text }}>{value}</span>
    </div>
  );
}
