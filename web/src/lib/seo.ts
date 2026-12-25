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

export interface Route {
  tab: ActiveTab;
  /** URL path this route is reached at. */
  path: string;
  regionId: string;
  /** Set only when the URL names a city; region pages show their top-ranked city instead. */
  citySlug: string | null;
}

const KNOWN_REGIONS = new Set([
  "sahel",
  "south-asia-heat",
  "tropical-arbovirus",
  "urban-smoke-basins",
]);

const HOME: Route = { tab: "monitor", path: "/", regionId: "sahel", citySlug: null };

export function parseRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, "").toLowerCase() || "/";
  if (path === "/methodology") return { ...HOME, tab: "methodology", path };
  if (path === "/privacy-policy") return { ...HOME, tab: "privacy", path };

  const match = path.match(/^\/regions\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/);
  if (match && KNOWN_REGIONS.has(match[1])) {
    return { tab: "monitor", path, regionId: match[1], citySlug: match[2] ?? null };
  }
  return HOME;
}

export function syncSeoHead(options: {
  route: Route;
  regionName?: string;
  indexName?: string;
  /** Pass only when the URL names a city that exists. */
  cityName?: string;
  cityCountry?: string;
  riskScore?: number | null;
  tier?: string | null;
}): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const { tab, regionId, citySlug } = options.route;
  let path = options.route.path;
  let title = "Human Weather Wellness Monitor — Atmospheric Exposure Risk Across 4 Climate Belts";
  let description =
    "Strictly non-commercial atmospheric exposure monitor tracking West Africa Sahel Harmattan dust, South Asia wet-bulb heat stress, Tropical arbovirus windows, and Urban smoke inversion basins (CC BY 4.0).";

  if (tab === "methodology") {
    title = "Methodology, Formulas & Remote MCP — Human Weather Wellness Monitor";
    description =
      "Transparent 0-100 risk formulas for Harmattan dust, Stull wet-bulb heat, Aedes climate windows, and smoke basins, plus authless Streamable HTTP /mcp connection guide.";
  } else if (tab === "privacy") {
    title = "Privacy Policy — Human Weather Wellness Monitor";
    description =
      "Privacy policy and cookie/site-state disclosure for the strictly non-commercial, zero-tracking Human Weather Wellness Monitor.";
  } else if (options.regionName && citySlug && options.cityName) {
    const scorePart =
      options.riskScore != null && options.tier
        ? ` (${Math.round(options.riskScore)}/100 ${options.tier})`
        : "";
    title = `${options.cityName}, ${options.cityCountry ?? ""} — ${options.indexName ?? options.regionName}${scorePart} | Human Weather Wellness Monitor`;
    description = `Daily atmospheric exposure telemetry and 14-day outlook for ${options.cityName} under ${options.indexName ?? options.regionName}. Non-commercial Open-Meteo CC BY 4.0 dataset.`;
  } else if (options.regionName && path !== "/") {
    path = `/regions/${regionId}`; // also covers unknown city names in the URL
    title = `${options.regionName} (${options.indexName ?? "Atmospheric Risk"}) — Human Weather Wellness Monitor`;
    description = `Live 0-100 atmospheric exposure scores, 90-day curves, and 14-day forecast outlooks for ${options.regionName}. Open REST API, CSV archives, and Remote MCP.`;
  }

  document.title = title;

  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) {
    metaDesc.setAttribute("content", description);
  }

  let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement("link");
    canonical.rel = "canonical";
    document.head.appendChild(canonical);
  }
  canonical.href = `${window.location.origin}${path}`;
}
