import "./env.js";
import { fetchHaltFeed, storeHaltEvents } from "./halts.js";

const events = await fetchHaltFeed();
storeHaltEvents(events);

const rows = events.map((e) => ({
  Sym: e.sym,
  Reason: e.reasonCode,
  Market: e.market,
  "Halt At (ET)": new Date(e.haltAt).toLocaleTimeString("en-US", { timeZone: "America/New_York" }),
  Status: e.resumed ? "resumed" : "HALTED",
}));

console.table(rows);
console.log(`${events.length} halt events fetched live, ${events.filter((e) => !e.resumed).length} still halted.`);
