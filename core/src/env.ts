import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

export const FINNHUB_KEY = process.env.FINNHUB_KEY ?? "";

if (!FINNHUB_KEY) {
  console.warn("[env] FINNHUB_KEY not set — news enrichment will be disabled");
}
