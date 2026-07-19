import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface Config {
  floatCapM: number;
  pollSecs: number;
  haltPollSecs: number;
  hotDeltaRv: number;
  blazingRv: number;
  alertCooldownMin: number;
  tz: string;
  marketTz: string;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// core/src (or core/dist when compiled) -> repo root
const configPath = path.resolve(__dirname, "../../config.json");

export const config: Config = JSON.parse(fs.readFileSync(configPath, "utf-8"));
