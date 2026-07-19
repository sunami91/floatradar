import { describe, expect, it } from "vitest";
import { computeHeatScore } from "./heat.js";

const cfg = { blazingRv: 100, floatCapM: 20 };

describe("computeHeatScore", () => {
  it("weights RV at 60% — RV at blazingRv with no news/float info scores 60", () => {
    expect(computeHeatScore({ rv: 100, floatM: null, newsAgeMinutes: null }, cfg)).toBe(60);
  });

  it("clamps the RV component at 100 even when RV far exceeds blazingRv", () => {
    expect(computeHeatScore({ rv: 500, floatM: null, newsAgeMinutes: null }, cfg)).toBe(60);
  });

  it("adds up to 20 points for a fresh (0-minute-old) news headline, decaying to 0 by 60min", () => {
    const fresh = computeHeatScore({ rv: 0, floatM: null, newsAgeMinutes: 0 }, cfg);
    const stale = computeHeatScore({ rv: 0, floatM: null, newsAgeMinutes: 60 }, cfg);
    const noNews = computeHeatScore({ rv: 0, floatM: null, newsAgeMinutes: null }, cfg);
    expect(fresh).toBe(20);
    expect(stale).toBe(0);
    expect(noNews).toBe(0);
  });

  it("adds up to 20 points for float tightness — 0 float scores full 20, float at cap scores 0", () => {
    expect(computeHeatScore({ rv: 0, floatM: 0, newsAgeMinutes: null }, cfg)).toBe(20);
    expect(computeHeatScore({ rv: 0, floatM: 20, newsAgeMinutes: null }, cfg)).toBe(0);
    expect(computeHeatScore({ rv: 0, floatM: 10, newsAgeMinutes: null }, cfg)).toBe(10);
  });

  it("combines all three components to reach 100 for a maximal ticker", () => {
    expect(computeHeatScore({ rv: 100, floatM: 0, newsAgeMinutes: 0 }, cfg)).toBe(100);
  });

  it("never returns outside [0, 100]", () => {
    const score = computeHeatScore({ rv: 1000, floatM: -5, newsAgeMinutes: -10 }, cfg);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });
});
