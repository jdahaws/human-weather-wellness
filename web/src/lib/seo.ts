/**
 * Client-side SEO route parser & dynamic head metadata synchronizer.
 *
 * Aligns browser URLs with /sitemap.xml entries:
 * - /
 * - /methodology
 * - /regions/:region
 * - /regions/:region/:city
 */

export type ActiveTab = "monitor" | "methodology" | "privacy";

export interface InitialRoute {
  tab: ActiveTab;
  regionId: string;
  citySlug: string | null;
}

const KNOWN_REGIONS = new Set([
  "sahel",
  "south-asia-heat",
  "tropical-arbovirus",
  "urban-smoke-basins",
]);

export function parseInitialRoute(): InitialRoute {
  if (typeof window === "undefined") {
    return { tab: "monitor", regionId: "sahel", citySlug: null };
  }
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/methodology") {
    return { tab: "methodology", regionId: "sahel", citySlug: null };
  }
  if (path === "/privacy-policy") {
    return { tab: "privacy", regionId: "sahel", citySlug: null };
  }
  const match = path.match(/^\/regions\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/i);
  if (match) {
    const reg = match[1].toLowerCase();
    const city = match[2] ? match[2].toLowerCase() : null;
    if (KNOWN_REGIONS.has(reg)) {
      return { tab: "monitor", regionId: reg, citySlug: city };
    }
  }
  return { tab: "monitor", regionId: "sahel", citySlug: null };
}

export function syncSeoHead(options: {
  tab: ActiveTab;
  regionId: string;
  regionName?: string;
  indexName?: string;
  citySlug?: string | null;
  cityName?: string;
  cityCountry?: string;
  riskScore?: number | null;
  tier?: string | null;
}): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  let path = "/";
  let title = "Human Weather Wellness Monitor — Atmospheric Exposure Risk Across 4 Climate Belts";
  let description =
    "Strictly non-commercial atmospheric exposure monitor tracking West Africa Sahel Harmattan dust, South Asia wet-bulb heat stress, Tropical arbovirus windows, and Urban smoke inversion basins (CC BY 4.0).";

  if (options.tab === "methodology") {
    path = "/methodology";
    title = "Methodology, Formulas & Remote MCP — Human Weather Wellness Monitor";
    description =
      "Transparent 0-100 risk formulas for Harmattan dust, Stull wet-bulb heat, Aedes climate windows, and smoke basins, plus authless Streamable HTTP /mcp connection guide.";
  } else if (options.tab === "privacy") {
    path = "/privacy-policy";
    title = "Privacy Policy — Human Weather Wellness Monitor";
    description =
      "Privacy policy and cookie/site-state disclosure for the strictly non-commercial, zero-tracking Human Weather Wellness Monitor.";
  } else if (options.regionName && options.citySlug && options.cityName) {
    path = `/regions/${options.regionId}/${options.citySlug}`;
    const scorePart =
      options.riskScore != null && options.tier
        ? ` (${Math.round(options.riskScore)}/100 ${options.tier})`
        : "";
    title = `${options.cityName}, ${options.cityCountry ?? ""} — ${options.indexName ?? options.regionName}${scorePart} | Human Weather Wellness Monitor`;
    description = `Daily atmospheric exposure telemetry and 14-day outlook for ${options.cityName} under ${options.indexName ?? options.regionName}. Non-commercial Open-Meteo CC BY 4.0 dataset.`;
  } else if (options.regionName) {
    path = `/regions/${options.regionId}`;
    title = `${options.regionName} (${options.indexName ?? "Atmospheric Risk"}) — Human Weather Wellness Monitor`;
    description = `Live 0-100 atmospheric exposure scores, 90-day curves, and 14-day forecast outlooks for ${options.regionName}. Open REST API, CSV archives, and Remote MCP.`;
  }

  if (window.location.pathname !== path) {
    window.history.replaceState(null, "", path);
  }

  document.title = title;

  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) {
    metaDesc.setAttribute("content", description);
  }

  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) {
    canonical.setAttribute("href", `${window.location.origin}${path}`);
  }
}
