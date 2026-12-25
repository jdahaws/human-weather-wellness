import { pageMeta } from "../../../schemas/page-meta";
import type { PressurePayload } from "../../../schemas/types";

export type ActiveTab = "pressure" | "monitor" | "methodology" | "privacy";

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

const HOME: Route = { tab: "pressure", path: "/", regionId: "sahel", citySlug: null };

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

/** Keep the title, description and canonical link right while moving between pages. */
export function syncSeoHead(route: Route, pressure: PressurePayload | null): void {
  // Until the overview loads, keep the tags the Worker already set for this URL
  if (route.tab === "monitor" && !pressure) return;
  const meta = pageMeta(route.path, pressure);
  document.title = meta.title;
  document.querySelector('meta[name="description"]')?.setAttribute("content", meta.description);

  let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement("link");
    canonical.rel = "canonical";
    document.head.appendChild(canonical);
  }
  canonical.href = `${window.location.origin}${meta.path}`;
}
