import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseHaltFeed } from "./halts.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = fs.readFileSync(path.resolve(__dirname, "../fixtures/halts-sample.xml"), "utf-8");

describe("parseHaltFeed", () => {
  it("parses the recorded Nasdaq halts feed fixture into halt events", async () => {
    const events = await parseHaltFeed(fixture);
    expect(events.length).toBe(47);
    for (const e of events) {
      expect(e.sym).toMatch(/^[A-Z]+(\.[A-Z]+)?$/); // e.g. plain "NIPG" or a warrant "OPFI.W"
      expect(e.haltAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
      expect(typeof e.resumed).toBe("boolean");
    }
  });

  it("marks halts with an empty ResumptionQuoteTime as still-halted (resumed: false, resumedAt: null)", async () => {
    const events = await parseHaltFeed(fixture);
    const stillHalted = events.filter((e) => !e.resumed);
    expect(stillHalted.length).toBeGreaterThan(0);
    for (const e of stillHalted) expect(e.resumedAt).toBeNull();
  });

  it("marks halts with a resumption time as resumed, with a valid ISO resumedAt after haltAt", async () => {
    const events = await parseHaltFeed(fixture);
    const resumed = events.filter((e) => e.resumed);
    expect(resumed.length).toBeGreaterThan(0);
    for (const e of resumed) {
      expect(e.resumedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
      expect(Date.parse(e.resumedAt!)).toBeGreaterThanOrEqual(Date.parse(e.haltAt));
    }
  });

  it("parses a known entry (NIPG) with the right fields and correct ET->UTC conversion", async () => {
    const events = await parseHaltFeed(fixture);
    const nipg = events.find((e) => e.sym === "NIPG");
    expect(nipg).toBeDefined();
    expect(nipg?.issueName).toBe("NIP Group Inc. American Dep Sh");
    expect(nipg?.market).toBe("NASDAQ");
    expect(nipg?.reasonCode).toBe("LUDP");
    // 07/17/2026 12:12:03.316 ET (EDT, UTC-4) -> 16:12:03 UTC
    expect(nipg?.haltAt).toBe("2026-07-17T16:12:03.000Z");
  });
});
