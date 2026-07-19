export interface RvPoint {
  rv: number;
  ts: string; // ISO timestamp
}

export type MomentumType = "HOT" | "BLAZING";

export interface MomentumTransition {
  type: MomentumType;
  fromRv: number;
  toRv: number;
  delta: number;
  durationMs: number;
  /** ISO timestamp of the rung that fired the transition. */
  atTs: string;
  /** "RV a→b (Δ+n / duration)" */
  label: string;
}

/** Collapses consecutive equal RV readings — "today's distinct RV steps." */
export function buildLadder(readings: RvPoint[]): RvPoint[] {
  const ladder: RvPoint[] = [];
  for (const r of readings) {
    if (ladder.length === 0 || ladder[ladder.length - 1].rv !== r.rv) {
      ladder.push(r);
    }
  }
  return ladder;
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h > 0 ? `${h}h${m}m` : `${m}m`;
}

function transitionFrom(type: MomentumType, prev: RvPoint, curr: RvPoint): MomentumTransition {
  const delta = curr.rv - prev.rv;
  const durationMs = new Date(curr.ts).getTime() - new Date(prev.ts).getTime();
  return {
    type,
    fromRv: prev.rv,
    toRv: curr.rv,
    delta,
    durationMs,
    atTs: curr.ts,
    label: `RV ${prev.rv}x → ${curr.rv}x (Δ+${delta}x / ${formatDuration(durationMs)})`,
  };
}

/**
 * Walks a ticker's RV ladder (distinct steps, skip-unchanged already applied)
 * and reports momentum transitions:
 *  - HOT fires the first time either (a) two consecutive rungs rise in a row,
 *    or (b) a single rung-to-rung rise is >= hotDeltaRv.
 *  - BLAZING fires the first time a rung's RV reaches/crosses blazingRv.
 * Each transition type fires at most once per ladder — later qualifying
 * rises don't re-trigger an already-fired transition. A drop resets the
 * consecutive-rise streak (but not the fired flags).
 */
export function detectMomentum(
  ladder: RvPoint[],
  opts: { hotDeltaRv: number; blazingRv: number }
): MomentumTransition[] {
  const transitions: MomentumTransition[] = [];
  let consecutiveRises = 0;
  let hotFired = false;
  let blazingFired = false;

  for (let i = 1; i < ladder.length; i++) {
    const prev = ladder[i - 1];
    const curr = ladder[i];
    const delta = curr.rv - prev.rv;

    if (delta <= 0) {
      consecutiveRises = 0;
      continue;
    }

    consecutiveRises += 1;

    if (!hotFired && (consecutiveRises >= 2 || delta >= opts.hotDeltaRv)) {
      hotFired = true;
      transitions.push(transitionFrom("HOT", prev, curr));
    }

    if (!blazingFired && curr.rv >= opts.blazingRv) {
      blazingFired = true;
      transitions.push(transitionFrom("BLAZING", prev, curr));
    }
  }

  return transitions;
}
