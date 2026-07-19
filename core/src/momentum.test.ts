import { describe, expect, it } from "vitest";
import { buildLadder, detectMomentum, type RvPoint } from "./momentum.js";

const base = Date.parse("2026-07-17T13:30:00.000Z");
const at = (min: number): string => new Date(base + min * 60_000).toISOString();

describe("buildLadder", () => {
  it("collapses consecutive equal readings, keeping distinct RV steps", () => {
    const readings: RvPoint[] = [
      { rv: 5, ts: at(0) },
      { rv: 5, ts: at(5) },
      { rv: 8, ts: at(10) },
      { rv: 8, ts: at(15) },
      { rv: 8, ts: at(20) },
      { rv: 12, ts: at(25) },
    ];
    const ladder = buildLadder(readings);
    expect(ladder.map((r) => r.rv)).toEqual([5, 8, 12]);
  });
});

describe("detectMomentum", () => {
  const opts = { hotDeltaRv: 20, blazingRv: 100 };

  it("fires HOT after two consecutive rises and BLAZING once RV crosses blazingRv, each exactly once", () => {
    const ladder: RvPoint[] = [
      { rv: 5, ts: at(0) },
      { rv: 8, ts: at(10) }, // rise 1 (delta 3)
      { rv: 12, ts: at(20) }, // rise 2 (delta 4) -> HOT here
      { rv: 20, ts: at(30) }, // rise 3, HOT already fired
      { rv: 150, ts: at(45) }, // crosses blazingRv -> BLAZING here
    ];

    const transitions = detectMomentum(ladder, opts);

    expect(transitions).toHaveLength(2);
    expect(transitions.filter((tr) => tr.type === "HOT")).toHaveLength(1);
    expect(transitions.filter((tr) => tr.type === "BLAZING")).toHaveLength(1);

    const hot = transitions.find((tr) => tr.type === "HOT")!;
    expect(hot.fromRv).toBe(8);
    expect(hot.toRv).toBe(12);
    expect(hot.delta).toBe(4);
    expect(hot.label).toBe("RV 8x → 12x (Δ+4x / 10m)");

    const blazing = transitions.find((tr) => tr.type === "BLAZING")!;
    expect(blazing.fromRv).toBe(20);
    expect(blazing.toRv).toBe(150);
    expect(blazing.delta).toBe(130);
    expect(blazing.label).toBe("RV 20x → 150x (Δ+130x / 15m)");
  });

  it("fires HOT on a single big jump (delta >= hotDeltaRv) without needing two consecutive rises", () => {
    const ladder: RvPoint[] = [
      { rv: 5, ts: at(0) },
      { rv: 30, ts: at(5) }, // delta 25 >= hotDeltaRv(20)
    ];

    const transitions = detectMomentum(ladder, opts);

    expect(transitions).toHaveLength(1);
    expect(transitions[0].type).toBe("HOT");
    expect(transitions[0].fromRv).toBe(5);
    expect(transitions[0].toRv).toBe(30);
  });

  it("does not fire HOT/BLAZING on a flat or falling ladder", () => {
    const ladder: RvPoint[] = [
      { rv: 40, ts: at(0) },
      { rv: 35, ts: at(5) },
      { rv: 30, ts: at(10) },
    ];

    expect(detectMomentum(ladder, opts)).toHaveLength(0);
  });

  it("resets the consecutive-rise streak on a drop, so two isolated single rises don't trigger HOT", () => {
    const ladder: RvPoint[] = [
      { rv: 10, ts: at(0) },
      { rv: 15, ts: at(5) }, // rise 1 (delta 5, streak=1)
      { rv: 12, ts: at(10) }, // drop -> streak resets to 0
      { rv: 18, ts: at(15) }, // rise 1 again (delta 6, streak=1)
    ];

    expect(detectMomentum(ladder, opts)).toHaveLength(0);
  });

  it("keeps firing exactly once each even as RV keeps climbing well past both thresholds", () => {
    const ladder: RvPoint[] = [
      { rv: 5, ts: at(0) },
      { rv: 9, ts: at(5) },
      { rv: 14, ts: at(10) }, // HOT fires here (2 consecutive rises)
      { rv: 120, ts: at(15) }, // BLAZING fires here
      { rv: 200, ts: at(20) }, // still rising, both already fired
      { rv: 400, ts: at(25) },
    ];

    const transitions = detectMomentum(ladder, opts);
    expect(transitions).toHaveLength(2);
    expect(transitions.map((tr) => tr.type)).toEqual(["HOT", "BLAZING"]);
  });
});
