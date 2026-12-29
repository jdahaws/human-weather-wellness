import type { PressurePayload } from "./types";
import { WHY_IT_MATTERS } from "./why-it-matters";

export const SITE_NAME = "Human Weather Wellness Monitor";
export const TAGLINE =
  "See where heat, smoke, dry air and mosquito-friendly weather are building over the next two weeks, and what that means for the people living there.";

const NOT_ILLNESS = "Shows weather exposure, not illness.";

export interface PageMeta {
  /** Canonical path. Unknown cities map to their region, unknown pages to home. */
  path: string;
  title: string;
  description: string;
}

/** Title and description for a URL. The Worker uses it for link previews, the site for the live page. */
export function pageMeta(pathname: string, pressure: PressurePayload | null): PageMeta {
  const path = pathname.replace(/\/+$/, "").toLowerCase() || "/";
  if (path === "/methodology") {
    return {
      path,
      title: `Methodology and MCP | ${SITE_NAME}`,
      description:
        "How the 0-100 exposure scores are calculated, where the data comes from, and how to connect your AI assistant.",
    };
  }
  if (path === "/privacy-policy") {
    return {
      path,
      title: `Privacy Policy | ${SITE_NAME}`,
      description: `Privacy policy for the non-commercial ${SITE_NAME}.`,
    };
  }

  const [, section, regionId, citySlug] = path.split("/");
  const region = section === "regions" ? pressure?.regions.find((r) => r.region_id === regionId) : undefined;
  if (region) {
    const city = region.cities.find((c) => c.slug === citySlug);
    const regionPath = `/regions/${region.region_id}`;
    return city
      ? {
          path: `${regionPath}/${city.slug}`,
          title: `${city.name}, ${city.country}: ${region.hazard.toLowerCase()} outlook | ${SITE_NAME}`,
          description: `${city.text} ${NOT_ILLNESS}`,
        }
      : {
          path: regionPath,
          title: `${WHY_IT_MATTERS[region.region_id]?.searchTitle ?? `${region.hazard} in ${region.place}`} | ${SITE_NAME}`,
          // Why it matters comes first: search results cut descriptions short
          description: `${WHY_IT_MATTERS[region.region_id]?.summary.split(". ")[0].replace(/\.?$/, ".") ?? ""} ${region.text} ${NOT_ILLNESS}`.trim(),
        };
  }
  // Without data we can't check the name, so keep the URL rather than call it a copy of the home page
  const plainRegionUrl = !pressure && /^\/regions\/[a-z0-9-]+(\/[a-z0-9-]+)?$/.test(path);
  return { path: plainRegionUrl ? path : "/", title: `${SITE_NAME}: this week's pressure`, description: TAGLINE };
}
