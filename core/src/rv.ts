import { sessionFractionElapsed } from "./marketTime.js";

/**
 * Time-adjusted relative volume: naive volume/avgVolume understates early
 * session momentum, since only a fraction of the day's expected volume has
 * traded so far. Scale the expectation down by how much of the session has
 * elapsed before dividing.
 */
export function computeRv(regularMarketVolume: number, averageDailyVolume3Month: number, now: Date = new Date()): number {
  const fraction = sessionFractionElapsed(now);
  const expectedVolSoFar = averageDailyVolume3Month * fraction;
  const rv = regularMarketVolume / Math.max(expectedVolSoFar, 1);
  return Math.round(rv);
}
