import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string) {
  return JSON.parse(fs.readFileSync(path.resolve(__dirname, "../fixtures", name), "utf-8"));
}

const screenerFixture = loadFixture("yahoo-screener-day_gainers.json");
const quoteFixture = loadFixture("yahoo-quote.json");
const quoteSummaryFixture = loadFixture("yahoo-quotesummary.json");

const screenerMock = vi.fn();
const quoteMock = vi.fn();
const quoteSummaryMock = vi.fn();

// yahoo.ts instantiates `new YahooFinance(...)` once at module load — mocking
// the module (hoisted by vitest above these imports) means that instance's
// methods are our mocks, so no changes to yahoo.ts's own code are needed to
// run it fully offline against recorded fixtures.
vi.mock("yahoo-finance2", () => ({
  default: class {
    screener = screenerMock;
    quote = quoteMock;
    quoteSummary = quoteSummaryMock;
  },
}));

const { discoverTickers, enrichQuotes, fetchFloatShares } = await import("./yahoo.js");

beforeEach(() => {
  screenerMock.mockReset();
  quoteMock.mockReset();
  quoteSummaryMock.mockReset();
});

describe("discoverTickers (offline, recorded screener fixture)", () => {
  it("extracts and dedupes symbols across all three screeners", async () => {
    screenerMock.mockResolvedValue(screenerFixture);

    const symbols = await discoverTickers();

    expect(symbols.length).toBeGreaterThan(0);
    expect(new Set(symbols).size).toBe(symbols.length);
    for (const sym of symbols) expect(typeof sym).toBe("string");
    expect(screenerMock).toHaveBeenCalledTimes(3); // day_gainers, most_actives, small_cap_gainers
  });
});

describe("enrichQuotes (offline, recorded quote fixture)", () => {
  it("maps a batched quote() response onto DiscoveredQuote fields", async () => {
    quoteMock.mockResolvedValue(quoteFixture);

    const quotes = await enrichQuotes(["AAPL", "TSLA", "KOD"]);

    expect(quotes).toHaveLength(quoteFixture.length);
    const aapl = quotes.find((q) => q.symbol === "AAPL");
    expect(aapl).toBeDefined();
    expect(aapl!.regularMarketPrice).toBeGreaterThan(0);
    expect(aapl!.averageDailyVolume3Month).toBeGreaterThan(0);
    expect(aapl!.marketCap).toBeGreaterThan(0);
  });

  it("returns [] for an empty symbol list without calling quote()", async () => {
    const quotes = await enrichQuotes([]);
    expect(quotes).toEqual([]);
    expect(quoteMock).not.toHaveBeenCalled();
  });
});

describe("fetchFloatShares (offline, recorded quoteSummary fixture)", () => {
  it("extracts floatShares from defaultKeyStatistics", async () => {
    quoteSummaryMock.mockResolvedValue(quoteSummaryFixture);

    const floatShares = await fetchFloatShares("AAPL");

    expect(floatShares).toBe(quoteSummaryFixture.defaultKeyStatistics.floatShares);
  });
});
