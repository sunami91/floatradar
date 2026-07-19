export interface HeatInputs {
  rv: number;
  floatM: number | null;
  /** Minutes since the attached news headline was published; null = no news. */
  newsAgeMinutes: number | null;
}

export interface HeatConfig {
  blazingRv: number;
  floatCapM: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Heat score (0-100): RV momentum 60% + news recency 20% + float tightness 20%.
 * Recomputed fresh every cycle from current inputs — no smoothing/memory.
 *  - RV: linear against blazingRv; RV >= blazingRv maxes this component out.
 *  - News: 100 at publish time, decays linearly to 0 by 60 minutes old;
 *    no attached news scores 0.
 *  - Float: 100 at float=0 shares, linearly down to 0 at float=floatCapM
 *    (tighter float ⇒ hotter); unknown float scores 0.
 */
export function computeHeatScore(inputs: HeatInputs, cfg: HeatConfig): number {
  const rvScore = clamp((inputs.rv / cfg.blazingRv) * 100, 0, 100);

  const newsScore = inputs.newsAgeMinutes == null ? 0 : clamp(100 - (inputs.newsAgeMinutes / 60) * 100, 0, 100);

  const floatScore =
    inputs.floatM == null ? 0 : clamp(((cfg.floatCapM - inputs.floatM) / cfg.floatCapM) * 100, 0, 100);

  const heat = rvScore * 0.6 + newsScore * 0.2 + floatScore * 0.2;
  return Math.round(clamp(heat, 0, 100));
}
