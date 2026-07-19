/**
 * Color roles, validated against the dataviz skill's six-check categorical
 * validator (dark mode, surface #10141D):
 *  - agent identity colors: PASS lightness/chroma/contrast, CVD in the 6-8
 *    "floor" band (legal only with secondary encoding — every agent badge
 *    always carries its name/icon, never color alone).
 *  - status colors: the skill's fixed, reserved status scale — always
 *    paired with an icon + label, never judged by the categorical checks.
 */

export const C = {
  bg: "#0A0D13",
  panel: "#10141D",
  panelUp: "#161C28",
  panelHover: "#1B2230",
  line: "#1F2734",
  text: "#E8ECF3",
  dim: "#8A94A6",
  faint: "#4A5468",

  // Brand accent — the app's primary interactive color (nav, links, focus, logo).
  brand: "#3987E5",
  brandDim: "#1c5cab",

  // Fixed status palette — state, never identity. Always icon + label.
  good: "#0CA30C",
  warning: "#FAB219",
  serious: "#EC835A",
  critical: "#D03B3B",
} as const;

export type AgentId = "rv-surge" | "news-watch" | "halt-tracker" | "volume-tracker";

// Categorical agent-identity colors — validated all-pairs-safe as a set
// (first four slots of the documented 8-hue theme). Always paired with the
// agent's name/icon per the CVD floor-band requirement.
export const AGENT_COLOR: Record<AgentId, string> = {
  "rv-surge": C.brand, // shares the brand hue — this is FloatRadar's signature signal
  "news-watch": "#008300",
  "halt-tracker": "#D55181",
  "volume-tracker": "#C98500",
};

export const AGENT_LABEL: Record<AgentId, string> = {
  "rv-surge": "RV Surge",
  "news-watch": "News",
  "halt-tracker": "Halts",
  "volume-tracker": "Volume",
};

// Sequential blue ramp (magnitude encoding) — 100 (near-surface) -> 700 (deep).
export const SEQUENTIAL_BLUE = [
  "#cde2fb",
  "#9ec5f4",
  "#6da7ec",
  "#3987e5",
  "#256abf",
  "#184f95",
  "#0d366b",
] as const;

export const FONT_DATA = "'JetBrains Mono','SFMono-Regular',Consolas,monospace";
export const FONT_DISPLAY = "'Barlow Condensed','Arial Narrow',sans-serif";
