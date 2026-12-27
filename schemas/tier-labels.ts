import type { RiskTier } from "./types";

export const MOSQUITO_REGION_ID = "tropical-arbovirus";

/**
 * The mosquito score is near its top for much of the year in many tropical cities, so "Extreme"
 * would read as an emergency. Only the wording differs: the data and API keep the usual tiers.
 * Keep in step with TIER_WORDS in etl/src/hww_etl/pressure.py.
 */
export const MOSQUITO_TIER_LABELS: Record<RiskTier, string> = {
  Low: "Unfavorable",
  Moderate: "Less favorable",
  High: "Favorable",
  Extreme: "Very favorable",
};

export const MOSQUITO_NOTE =
  "\"Very favorable\" means the weather suits mosquitoes. That is common in the tropics and doesn't predict dengue cases.";

export function tierLabel(regionId: string, tier: RiskTier): string {
  return regionId === MOSQUITO_REGION_ID ? MOSQUITO_TIER_LABELS[tier] : tier;
}
