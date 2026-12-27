import { tierLabel } from "../../../schemas/tier-labels";
import type { RiskTier, TrendDirection } from "../../../schemas/types";

export interface TierStyle {
  label: string;
  text: string;
  bg: string;
  border: string;
  dot: string;
  hex: string;
  barHex: string;
}

export const TIERS: RiskTier[] = ["Low", "Moderate", "High", "Extreme"];

export const TIER_STYLES: Record<RiskTier, TierStyle> = {
  Low: {
    label: "Low",
    text: "text-[#176450]",
    bg: "bg-[#e7f5f0]",
    border: "border-[#bddfd3]",
    dot: "bg-[#1f7a63]",
    hex: "#1f7a63",
    barHex: "#2a8b72",
  },
  Moderate: {
    label: "Moderate",
    text: "text-[#925506]",
    bg: "bg-[#fef4e4]",
    border: "border-[#eed3a5]",
    dot: "bg-[#c67b12]",
    hex: "#c67b12",
    barHex: "#d38b1e",
  },
  High: {
    label: "High",
    text: "text-[#a93c0f]",
    bg: "bg-[#fdefe6]",
    border: "border-[#efc7b2]",
    dot: "bg-[#c94a16]",
    hex: "#c94a16",
    barHex: "#d55622",
  },
  Extreme: {
    label: "Extreme",
    text: "text-[#8e1a20]",
    bg: "bg-[#fce9ea]",
    border: "border-[#eab9bc]",
    dot: "bg-[#a71e25]",
    hex: "#a71e25",
    barHex: "#b8242b",
  },
};

/** Neutral style for days with no score. Missing data must never look like "Low" risk. */
export const NO_DATA_STYLE = {
  label: "No data",
  text: "text-[#59616c]",
  bg: "bg-[#f0ece2]",
  border: "border-[#dfd9cc]",
  dot: "bg-[#8b919a]",
  hex: "#8b919a",
  barHex: "#8b919a",
};

/** Colors and the label to show; mosquito tiers are worded differently. */
export function tierStyle(tier: RiskTier | null, regionId: string): TierStyle {
  return tier ? { ...TIER_STYLES[tier], label: tierLabel(regionId, tier) } : NO_DATA_STYLE;
}

export function trendMeta(direction: TrendDirection | undefined): {
  symbol: string;
  label: string;
  toneClass: string;
} {
  switch (direction) {
    case "rising":
      return { symbol: "↗", label: "Rising", toneClass: "text-[#a93c0f]" };
    case undefined:
      return { symbol: "", label: "No trend", toneClass: "text-[#59616c]" };
    case "falling":
      return { symbol: "↘", label: "Easing", toneClass: "text-[#176450]" };
    default:
      return { symbol: "→", label: "Steady", toneClass: "text-[#59616c]" };
  }
}

export function formatUtcTimestamp(iso: string | undefined): string {
  if (!iso) return "Unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

export function computeFreshness(
  lastUpdatedIso: string | undefined,
  thresholds = { fresh_max: 30, stale_max: 72 }
): {
  state: "fresh" | "stale" | "outdated" | "unknown";
  ageHours: number | null;
  label: string;
  classes: string;
} {
  if (!lastUpdatedIso) {
    return {
      state: "unknown",
      ageHours: null,
      label: "Status Unknown",
      classes: "bg-[#f0ece2] text-[#59616c] border-[#dfd9cc]",
    };
  }
  const ms = Date.parse(lastUpdatedIso);
  if (!Number.isFinite(ms)) {
    return {
      state: "unknown",
      ageHours: null,
      label: "Status Unknown",
      classes: "bg-[#f0ece2] text-[#59616c] border-[#dfd9cc]",
    };
  }
  const ageHours = Math.max(0, (Date.now() - ms) / 3_600_000);
  const rounded = Math.round(ageHours * 10) / 10;
  if (ageHours <= thresholds.fresh_max) {
    return {
      state: "fresh",
      ageHours: rounded,
      label: rounded < 1 ? "Fresh (<1h ago)" : `Fresh (${rounded}h ago)`,
      classes: "bg-[#e7f5f0] text-[#176450] border-[#bddfd3]",
    };
  }
  if (ageHours <= thresholds.stale_max) {
    return {
      state: "stale",
      ageHours: rounded,
      label: `Stale (${Math.round(ageHours)}h ago)`,
      classes: "bg-[#fef4e4] text-[#925506] border-[#eed3a5]",
    };
  }
  return {
    state: "outdated",
    ageHours: rounded,
    label: `Delayed (${Math.round(ageHours / 24)}d ago)`,
    classes: "bg-[#fce9ea] text-[#8e1a20] border-[#eab9bc]",
  };
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = Number(parts[1]) - 1;
  return `${months[m] ?? parts[1]} ${Number(parts[2])}`;
}
