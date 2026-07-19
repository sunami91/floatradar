import Parser from "rss-parser";
import { db } from "./db.js";
import { haltsCall } from "./resilient.js";
import { etWallClockToIso } from "./marketTime.js";

const HALTS_FEED_URL = "http://www.nasdaqtrader.com/rss.aspx?feed=tradehalts";
// Nasdaq's feed sits behind Incapsula bot-protection, which blocks requests
// without a browser-like User-Agent (or hammered in quick succession).
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

export interface HaltEvent {
  sym: string;
  issueName: string;
  market: string;
  reasonCode: string;
  haltAt: string; // ISO
  resumedAt: string | null; // ISO, null if still halted
  resumed: boolean;
}

interface HaltFeedItem {
  "ndaq:HaltDate"?: string;
  "ndaq:HaltTime"?: string;
  "ndaq:IssueSymbol"?: string;
  "ndaq:IssueName"?: string;
  "ndaq:Market"?: string;
  "ndaq:ReasonCode"?: string;
  "ndaq:ResumptionDate"?: string;
  "ndaq:ResumptionQuoteTime"?: string;
}

const HALT_ITEM_FIELDS: (keyof HaltFeedItem)[] = [
  "ndaq:HaltDate",
  "ndaq:HaltTime",
  "ndaq:IssueSymbol",
  "ndaq:IssueName",
  "ndaq:Market",
  "ndaq:ReasonCode",
  "ndaq:ResumptionDate",
  "ndaq:ResumptionQuoteTime",
];

const parser = new Parser<Record<string, unknown>, HaltFeedItem>({
  customFields: { item: HALT_ITEM_FIELDS },
});

/** Combines Nasdaq's separate MM/DD/YYYY date + HH:mm:ss(.SSS) wall-clock ET fields into an ISO instant. */
function combineEtDateTime(dateStr: string, timeStr: string): string | null {
  const [month, day, year] = dateStr.trim().split("/").map(Number);
  const timeMatch = timeStr.trim().match(/^(\d{2}):(\d{2}):(\d{2})/);
  if (!month || !day || !year || !timeMatch) return null;
  const [, hh, mm, ss] = timeMatch;
  return etWallClockToIso(year, month, day, Number(hh), Number(mm), Number(ss));
}

/** Parses Nasdaq's trade-halts RSS feed XML into halt events. */
export async function parseHaltFeed(xml: string): Promise<HaltEvent[]> {
  const feed = await parser.parseString(xml);
  const events: HaltEvent[] = [];

  for (const item of feed.items) {
    const sym = item["ndaq:IssueSymbol"];
    const haltDate = item["ndaq:HaltDate"];
    const haltTime = item["ndaq:HaltTime"];
    if (!sym || !haltDate || !haltTime) continue;

    const haltAt = combineEtDateTime(haltDate, haltTime);
    if (!haltAt) continue;

    const resumptionDate = item["ndaq:ResumptionDate"];
    const resumptionTime = item["ndaq:ResumptionQuoteTime"];
    const resumedAt =
      resumptionDate && resumptionTime && resumptionTime.trim() !== "" ? combineEtDateTime(resumptionDate, resumptionTime) : null;

    events.push({
      sym,
      issueName: item["ndaq:IssueName"] ?? sym,
      market: item["ndaq:Market"] ?? "",
      reasonCode: item["ndaq:ReasonCode"] ?? "",
      haltAt,
      resumedAt,
      resumed: resumedAt !== null,
    });
  }

  return events;
}

export async function fetchHaltFeed(): Promise<HaltEvent[]> {
  const xml = await haltsCall("nasdaq halts feed", async () => {
    const res = await fetch(HALTS_FEED_URL, { headers: { "User-Agent": USER_AGENT } });
    if (!res.ok) throw new Error(`halts feed HTTP ${res.status}`);
    return res.text();
  });
  return parseHaltFeed(xml);
}

const upsertHalt = db.prepare(`
  INSERT INTO halt_events (sym, issue_name, market, reason_code, halt_at, resumed_at, ts)
  VALUES (@sym, @issueName, @market, @reasonCode, @haltAt, @resumedAt, @ts)
  ON CONFLICT(sym, halt_at) DO UPDATE SET resumed_at = excluded.resumed_at, ts = excluded.ts
`);

export function storeHaltEvents(events: HaltEvent[], now: Date = new Date()): void {
  const nowIso = now.toISOString();
  const insertMany = db.transaction((evts: HaltEvent[]) => {
    for (const e of evts) upsertHalt.run({ ...e, ts: nowIso });
  });
  insertMany(events);
}

const selectLatestHalt = db.prepare<[string], { sym: string; halt_at: string; resumed_at: string | null; reason_code: string }>(
  "SELECT sym, halt_at, resumed_at, reason_code FROM halt_events WHERE sym = ? ORDER BY halt_at DESC LIMIT 1"
);

export function getLatestHaltForSymbol(symbol: string) {
  return selectLatestHalt.get(symbol) ?? null;
}
