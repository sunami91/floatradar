export interface PriceChangeWindows {
  m5: number;
  m30: number;
  h1: number;
  day: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Volatility rating (1-5 ⚡ bolts), computed from % price change over the
 * trailing 5m/30m/1h/day windows:
 *  1. Base score from the largest absolute swing across the four windows:
 *     >=20% -> 5, >=12% -> 4, >=6% -> 3, >=3% -> 2, else 1.
 *  2. +1 if the windows disagree a lot (spread = max-min across the four
 *     absolute values >= 10 percentage points) — a sudden spike that hasn't
 *     shown up in the longer windows yet, not a steady trend.
 *  3. +1 if float < 5M shares — a tight float amplifies the same volume into
 *     a bigger price swing.
 * Capped at 5.
 */
export function volatilityRating(chg: PriceChangeWindows, floatM: number | null): number {
  const values = [chg.m5, chg.m30, chg.h1, chg.day].map((v) => Math.abs(v));
  const maxSwing = Math.max(...values);
  const spread = maxSwing - Math.min(...values);

  let base = 1;
  if (maxSwing >= 20) base = 5;
  else if (maxSwing >= 12) base = 4;
  else if (maxSwing >= 6) base = 3;
  else if (maxSwing >= 3) base = 2;

  let bonus = 0;
  if (spread >= 10) bonus += 1;
  if (floatM != null && floatM < 5) bonus += 1;

  return clamp(base + bonus, 1, 5);
}
