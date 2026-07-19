import { describe, expect, it } from "vitest";
import { shouldFireAlert } from "./notifications.js";

describe("shouldFireAlert", () => {
  it("fires on a first-time upgrade to HOT", () => {
    const seen = new Map<string, number>();
    expect(shouldFireAlert("KLRS", undefined, "HOT", 30, seen, 1000)).toBe(true);
  });

  it("fires on a first-time upgrade straight to BLAZING", () => {
    const seen = new Map<string, number>();
    expect(shouldFireAlert("KLRS", undefined, "BLAZING", 30, seen, 1000)).toBe(true);
  });

  it("fires again on an upgrade from HOT to BLAZING", () => {
    const seen = new Map<string, number>();
    expect(shouldFireAlert("KLRS", "HOT", "BLAZING", 30, seen, 2000)).toBe(true);
  });

  it("never fires for WATCHING", () => {
    const seen = new Map<string, number>();
    expect(shouldFireAlert("KLRS", undefined, "WATCHING", 30, seen, 1000)).toBe(false);
    expect(shouldFireAlert("KLRS", "HOT", "WATCHING", 30, seen, 1000)).toBe(false);
  });

  it("never fires on a downgrade (BLAZING -> HOT)", () => {
    const seen = new Map<string, number>();
    expect(shouldFireAlert("KLRS", "BLAZING", "HOT", 30, seen, 1000)).toBe(false);
  });

  it("never fires on a same-tag repeat once already recorded", () => {
    const seen = new Map<string, number>();
    expect(shouldFireAlert("KLRS", undefined, "HOT", 30, seen, 1000)).toBe(true);
    expect(shouldFireAlert("KLRS", "HOT", "HOT", 30, seen, 1500)).toBe(false);
  });

  it("respects alertCooldownMin — a flapping ticker (HOT -> WATCHING -> HOT) doesn't re-fire within the cooldown window", () => {
    const seen = new Map<string, number>();
    const t0 = Date.parse("2026-07-17T13:00:00.000Z");
    expect(shouldFireAlert("KLRS", undefined, "HOT", 30, seen, t0)).toBe(true);
    // cools to WATCHING, then re-heats to HOT 10min later — still within the 30min cooldown for this (sym, tag)
    expect(shouldFireAlert("KLRS", "WATCHING", "HOT", 30, seen, t0 + 10 * 60_000)).toBe(false);
  });

  it("fires again for a flapping re-upgrade once the cooldown window has elapsed", () => {
    const seen = new Map<string, number>();
    const t0 = Date.parse("2026-07-17T13:00:00.000Z");
    expect(shouldFireAlert("KLRS", undefined, "HOT", 30, seen, t0)).toBe(true);
    expect(shouldFireAlert("KLRS", "WATCHING", "HOT", 30, seen, t0 + 31 * 60_000)).toBe(true);
  });

  it("tracks cooldowns independently per symbol", () => {
    const seen = new Map<string, number>();
    const t0 = 1000;
    expect(shouldFireAlert("KLRS", undefined, "HOT", 30, seen, t0)).toBe(true);
    expect(shouldFireAlert("GLXG", undefined, "HOT", 30, seen, t0 + 1)).toBe(true);
  });

  it("tracks cooldowns independently per (sym, tag) pair", () => {
    const seen = new Map<string, number>();
    const t0 = Date.parse("2026-07-17T13:00:00.000Z");
    expect(shouldFireAlert("KLRS", undefined, "HOT", 30, seen, t0)).toBe(true);
    // Upgrading further to BLAZING shortly after is a different key, so it fires independently.
    expect(shouldFireAlert("KLRS", "HOT", "BLAZING", 30, seen, t0 + 60_000)).toBe(true);
  });
});
