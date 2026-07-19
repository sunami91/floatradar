export const ET_TZ = "America/New_York";

/**
 * Illustrative U-shaped intraday volume curve: % of the day's total volume
 * expected in each 30-min bucket from 09:30 to 16:00 ET (13 buckets, sums to
 * 100). Heavier at the open/close, quieter around midday. This is a hardcoded
 * approximation, not empirically calibrated from real tape data.
 */
const INTRADAY_VOLUME_PCT = [15, 10, 8, 6, 5, 4, 4, 4, 5, 6, 8, 10, 15];

const OPEN_MIN = 9 * 60 + 30; // 09:30 ET
const CLOSE_MIN = 16 * 60; // 16:00 ET
const BUCKET_MIN = 30;

function etMinutesSinceMidnight(date: Date): number {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: ET_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = fmt.formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")!.value);
  const minute = Number(parts.find((p) => p.type === "minute")!.value);
  return hour * 60 + minute;
}

/** Fraction (0..1] of today's expected regular-session volume elapsed by `date`. */
export function sessionFractionElapsed(date: Date = new Date()): number {
  const minutesSinceMidnight = etMinutesSinceMidnight(date);

  if (minutesSinceMidnight <= OPEN_MIN) return 0.001;
  if (minutesSinceMidnight >= CLOSE_MIN) return 1;

  const minutesSinceOpen = minutesSinceMidnight - OPEN_MIN;
  const bucketIdx = Math.min(Math.floor(minutesSinceOpen / BUCKET_MIN), INTRADAY_VOLUME_PCT.length - 1);
  const bucketProgress = (minutesSinceOpen % BUCKET_MIN) / BUCKET_MIN;

  let elapsedPct = 0;
  for (let i = 0; i < bucketIdx; i++) elapsedPct += INTRADAY_VOLUME_PCT[i];
  elapsedPct += INTRADAY_VOLUME_PCT[bucketIdx] * bucketProgress;

  return Math.min(Math.max(elapsedPct / 100, 0.001), 1);
}

/** Today's session date (YYYY-MM-DD) in ET — the key the watch set resets on at 04:00 ET. */
export function sessionDateET(date: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: ET_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(date);
}

/** The UTC offset (in minutes, e.g. -240 for EDT) America/New_York is at on a given UTC instant. */
export function etOffsetMinutes(refUtc: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: ET_TZ,
    timeZoneName: "shortOffset",
  }).formatToParts(refUtc);
  const tz = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT-5";
  const match = tz.match(/GMT([+-]\d+)/);
  return (match ? Number(match[1]) : -5) * 60;
}

/** Converts an ET wall-clock date/time into an ISO UTC instant. */
export function etWallClockToIso(year: number, month: number, day: number, hour: number, minute: number, second: number): string {
  const noonUtcSameDay = new Date(Date.UTC(year, month - 1, day, 12));
  const offsetMin = etOffsetMinutes(noonUtcSameDay);
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second) - offsetMin * 60_000;
  return new Date(utcMs).toISOString();
}

/** Start-of-session boundary (04:00 ET) for the session date `date` falls in. */
export function sessionStartIso(date: Date = new Date()): string {
  const [y, m, d] = sessionDateET(date).split("-").map(Number);
  return etWallClockToIso(y, m, d, 4, 0, 0);
}
