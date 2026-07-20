import { db } from "@floatradar/core";
import { buildTickerViews } from "./view.js";

/**
 * A single news headline attached to a ticker, rendered as a moon orbiting its
 * star. news_cache holds only the latest headline per symbol (sym is its
 * PRIMARY KEY), so today this is always 0 or 1 moon per star — the shape is a
 * list so an append-only news history can populate it without a UI rewrite.
 */
export interface NewsMoon {
  headline: string;
  url: string;
  timestamp: string;
  ageMin: number;
}

export interface Star {
  sym: string;
  price: number | null;
  changePct: number | null;
  /** Latest RV reading — drives star radius. */
  rv: number;
  heat: number;
  floatM: number | null;
  floatUnknown: boolean;
  tag: "BLAZING" | "HOT" | "WATCHING";
  volatility: number;
  halted: boolean;
  /** Filtered off the hot list (float over cap) — rendered dim, still mapped. */
  excluded: boolean;
  excludeReason: string | null;
  moons: NewsMoon[];
}

export interface StarSystem {
  sector: string;
  stars: Star[];
  /** Sum of member heat — drives system size and placement priority. */
  totalHeat: number;
  /** Highest single heat in the system — drives system colour temperature. */
  peakHeat: number;
  /**
   * Tickers currently at each momentum tag. These are the app's own definitions
   * of "something is happening" (see detectMomentum), so the map can flag a
   * sector as needing attention on the same terms as the rest of the dashboard
   * rather than inventing a second, inconsistent notion of activity.
   */
  hotCount: number;
  blazingCount: number;
}

export interface GalaxySnapshot {
  systems: StarSystem[];
  generatedAt: string;
  /** Tickers whose sector Yahoo didn't return, bucketed into "Uncharted". */
  unclassified: number;
}

const UNCHARTED = "Uncharted";

const selectSectors = db.prepare<[], { sym: string; sector: string | null }>(
  "SELECT sym, sector FROM ticker_meta"
);

/**
 * Every watched ticker grouped into a star system by sector. Includes
 * float-excluded tickers (flagged) so the map stays populated outside the
 * handful that clear the hot-list filter — an empty galaxy is a worse
 * visualisation than a mostly-dim one.
 */
export function getGalaxySnapshot(now: Date = new Date()): GalaxySnapshot {
  const views = buildTickerViews(now);

  const sectorBySym = new Map<string, string>();
  for (const row of selectSectors.all()) {
    if (row.sector) sectorBySym.set(row.sym, row.sector);
  }

  const bySector = new Map<string, Star[]>();
  let unclassified = 0;

  for (const v of views) {
    const sector = sectorBySym.get(v.sym) ?? UNCHARTED;
    if (sector === UNCHARTED) unclassified += 1;

    const moons: NewsMoon[] = v.news
      ? [{ headline: v.news.headline, url: v.news.url, timestamp: new Date(now.getTime() - v.news.ageMin * 60_000).toISOString(), ageMin: v.news.ageMin }]
      : [];

    const star: Star = {
      sym: v.sym,
      price: v.price,
      changePct: v.changePct,
      rv: v.rvLadder[v.rvLadder.length - 1]?.rv ?? 0,
      heat: v.heat,
      floatM: v.floatM,
      floatUnknown: v.floatUnknown,
      tag: v.tag,
      volatility: v.volatility,
      halted: v.halted,
      excluded: v.excluded,
      excludeReason: v.excludeReason,
      moons,
    };

    const bucket = bySector.get(sector);
    if (bucket) bucket.push(star);
    else bySector.set(sector, [star]);
  }

  const systems: StarSystem[] = [];
  for (const [sector, stars] of bySector) {
    stars.sort((a, b) => b.heat - a.heat);
    systems.push({
      sector,
      stars,
      totalHeat: stars.reduce((sum, s) => sum + s.heat, 0),
      peakHeat: stars.reduce((max, s) => Math.max(max, s.heat), 0),
      hotCount: stars.filter((s) => s.tag === "HOT").length,
      blazingCount: stars.filter((s) => s.tag === "BLAZING").length,
    });
  }

  // Hottest systems first so the layout can seat them nearest the centre.
  systems.sort((a, b) => b.totalHeat - a.totalHeat);

  return { systems, generatedAt: now.toISOString(), unclassified };
}
