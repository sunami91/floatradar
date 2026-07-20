import type { GalaxySnapshot, NewsMoon, Star, StarSystem } from "./types.js";

/**
 * Synthetic galaxy for the dev "dummy data" toggle.
 *
 * The live feed only exercises whatever the market happens to be doing, so
 * states like SUPERNOVA (a sector holding a BLAZING ticker) and the news-moon
 * layer can go weeks without ever rendering. This fixture drives every visual
 * state at once so they can be checked deliberately.
 *
 * Deliberately NOT wired to any real endpoint, and the UI shows a persistent
 * banner while it's active — nothing here should ever be mistaken for a live
 * reading.
 */

/** Deterministic PRNG so the demo galaxy is identical every time it's opened. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rnd = mulberry32(41871);

const HEADLINES = [
  "Phase 2 trial hits primary endpoint",
  "Raises full-year guidance after record quarter",
  "Announces $40M registered direct offering",
  "Receives FDA breakthrough designation",
  "Short interest climbs to 31% of float",
  "Signs multi-year supply agreement",
  "CEO steps down, interim named",
  "Added to Russell microcap index",
];

interface SectorSpec {
  sector: string;
  count: number;
  /** How many tickers are BLAZING / HOT — this is what drives the sun's state. */
  blazing: number;
  hot: number;
  /** Peak heat used when nothing is hot; drives the quiet colour ramp. */
  quietPeak: number;
  newsOn: number;
  halted: number;
}

const SPEC: SectorSpec[] = [
  // The headline case: a sector in genuine crisis-mode — supernova.
  { sector: "Healthcare", count: 24, blazing: 2, hot: 3, quietPeak: 0, newsOn: 5, halted: 1 },
  { sector: "Technology", count: 38, blazing: 0, hot: 4, quietPeak: 0, newsOn: 4, halted: 0 },
  { sector: "Energy", count: 12, blazing: 0, hot: 2, quietPeak: 0, newsOn: 2, halted: 1 },
  { sector: "Financial Services", count: 16, blazing: 0, hot: 0, quietPeak: 52, newsOn: 1, halted: 0 },
  { sector: "Industrials", count: 14, blazing: 0, hot: 0, quietPeak: 41, newsOn: 1, halted: 0 },
  { sector: "Consumer Cyclical", count: 11, blazing: 0, hot: 0, quietPeak: 28, newsOn: 0, halted: 0 },
  { sector: "Basic Materials", count: 7, blazing: 0, hot: 0, quietPeak: 17, newsOn: 0, halted: 0 },
  { sector: "Communication Services", count: 9, blazing: 0, hot: 0, quietPeak: 9, newsOn: 1, halted: 0 },
  { sector: "Real Estate", count: 4, blazing: 0, hot: 0, quietPeak: 4, newsOn: 0, halted: 0 },
  { sector: "Utilities", count: 2, blazing: 0, hot: 0, quietPeak: 2, newsOn: 0, halted: 0 },
];

/** Obviously-synthetic symbols — never a real ticker, so demo data can't be misread. */
function demoSym(sectorIdx: number, i: number): string {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  return `Z${A[sectorIdx % A.length]}${A[i % A.length]}${A[(i * 7 + 3) % A.length]}`;
}

function moonsFor(sym: string, n: number): NewsMoon[] {
  const out: NewsMoon[] = [];
  for (let i = 0; i < n; i++) {
    const ageMin = Math.floor(4 + rnd() * 600);
    out.push({
      headline: HEADLINES[Math.floor(rnd() * HEADLINES.length)],
      url: "https://example.invalid/demo-headline",
      timestamp: new Date(Date.now() - ageMin * 60_000).toISOString(),
      ageMin,
    });
  }
  return out;
}

export function buildDemoGalaxy(): GalaxySnapshot {
  const systems: StarSystem[] = SPEC.map((spec, si) => {
    const stars: Star[] = [];

    for (let i = 0; i < spec.count; i++) {
      const isBlazing = i < spec.blazing;
      const isHot = !isBlazing && i < spec.blazing + spec.hot;
      const tag: Star["tag"] = isBlazing ? "BLAZING" : isHot ? "HOT" : "WATCHING";

      // Heat has to be consistent with the tag, or the sun's colour and the
      // detail panel would disagree with each other.
      const heat = isBlazing
        ? 88 + Math.floor(rnd() * 12)
        : isHot
          ? 62 + Math.floor(rnd() * 20)
          : Math.max(1, Math.floor(spec.quietPeak * (i === spec.blazing + spec.hot ? 1 : rnd())));

      const floatM = 0.4 + rnd() * 18;
      const excluded = rnd() < 0.28;
      const price = 1.2 + rnd() * 60;

      stars.push({
        sym: demoSym(si, i),
        price: Math.round(price * 100) / 100,
        changePct: Math.round((rnd() * 60 - 12) * 100) / 100,
        rv: isBlazing ? 120 + Math.floor(rnd() * 90) : isHot ? 25 + Math.floor(rnd() * 60) : Math.floor(rnd() * 14),
        heat,
        floatM: Math.round(floatM * 100) / 100,
        floatUnknown: false,
        tag,
        volatility: 1 + Math.floor(rnd() * 5),
        halted: i < spec.halted,
        excluded,
        excludeReason: excluded ? "float 41.2M > 20M cap" : null,
        moons: i < spec.newsOn ? moonsFor(demoSym(si, i), 1 + Math.floor(rnd() * 3)) : [],
      });
    }

    stars.sort((a, b) => b.heat - a.heat);

    return {
      sector: spec.sector,
      stars,
      totalHeat: stars.reduce((n, s) => n + s.heat, 0),
      peakHeat: stars.reduce((n, s) => Math.max(n, s.heat), 0),
      hotCount: stars.filter((s) => s.tag === "HOT").length,
      blazingCount: stars.filter((s) => s.tag === "BLAZING").length,
    };
  });

  systems.sort((a, b) => b.totalHeat - a.totalHeat);

  return { systems, generatedAt: new Date().toISOString(), unclassified: 0 };
}
