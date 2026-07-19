import { describe, expect, it } from "vitest";
import { volatilityRating } from "./volatility.js";

const flat = (v: number) => ({ m5: v, m30: v, h1: v, day: v });

describe("volatilityRating", () => {
  it("scores base tiers from max absolute swing, no bonuses", () => {
    expect(volatilityRating(flat(25), 50)).toBe(5);
    expect(volatilityRating(flat(15), 50)).toBe(4);
    expect(volatilityRating(flat(8), 50)).toBe(3);
    expect(volatilityRating(flat(4), 50)).toBe(2);
    expect(volatilityRating(flat(1), 50)).toBe(1);
  });

  it("adds +1 when float < 5M shares", () => {
    expect(volatilityRating(flat(4), 3)).toBe(3); // base 2 + float bump
    expect(volatilityRating(flat(4), 10)).toBe(2); // float >= 5M, no bump
  });

  it("adds +1 when the windows disagree a lot (spread >= 10pp)", () => {
    const spiky = { m5: 25, m30: 3, h1: 2, day: 1 }; // maxSwing 25 (base 5), spread 24
    expect(volatilityRating(spiky, 50)).toBe(5); // already capped at 5

    const midSpiky = { m5: 14, m30: 2, h1: 1, day: 1 }; // maxSwing 14 (base 4), spread 13
    expect(volatilityRating(midSpiky, 50)).toBe(5); // 4 + spread bump
  });

  it("caps the rating at 5 even with every bonus stacked", () => {
    const spiky = { m5: 25, m30: 1, h1: 1, day: 1 };
    expect(volatilityRating(spiky, 2)).toBe(5);
  });

  it("treats negative (down) swings the same as up swings via abs()", () => {
    expect(volatilityRating(flat(-25), 50)).toBe(5);
  });
});
