/**
 * Edge SEO & GEO (Generative Engine Optimization) endpoints backed directly by R2 JSON:
 * - GET /robots.txt         (crawler + AI search bot guidance)
 * - GET /sitemap.xml        (dynamic XML sitemap across all active regions & cities)
 * - GET /llms.txt           (llmstxt.org structured index for AI assistants & crawlers)
 * - GET /llms-full.txt      (live citation-ready Markdown digest across all 4 regions / 20 cities)
 * - GET /regions/:id.md     (why the weather matters for health, with sources, plus current scores)
 * - GET /.well-known/mcp.json (machine-readable Remote MCP server discovery card)
 */

import { MOSQUITO_NOTE, MOSQUITO_REGION_ID, tierLabel } from "../../schemas/tier-labels";
import type { ManifestPayload, PressurePayload, RegionalSummaryPayload } from "../../schemas/types";
import { WHY_IT_MATTERS } from "../../schemas/why-it-matters";
import {
  ATTRIBUTION_HEADERS,
  CORS_HEADERS,
  MCP_ATTRIBUTION_META,
  NON_CLINICAL_DISCLAIMER,
  OPEN_METEO_ATTRIBUTION,
} from "./attribution";
import { MCP_TOOL_NAMES } from "./mcp";
import { Env, readR2Json, r2Keys } from "./r2";
import { whyMarkdown } from "./why";

function xmlEscape(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function handleRobotsTxt(origin: string): Response {
  const body = [
    "# Human Weather Wellness Monitor — Strictly Non-Commercial Open Atmospheric Data",
    "# Data License: CC BY 4.0 (Open-Meteo + Copernicus CAMS)",
    "",
    "User-agent: *",
    "Allow: /",
    "",
    "# Explicitly welcome AI search & retrieval bots for public-interest climate-health discovery",
    "User-agent: OAI-SearchBot",
    "Allow: /",
    "",
    "User-agent: PerplexityBot",
    "Allow: /",
    "",
    "User-agent: Claude-SearchBot",
    "Allow: /",
    "",
    "User-agent: Google-Extended",
    "Allow: /",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    `# Generative Engine Index (GEO): ${origin}/llms.txt`,
    `# Live Digest for LLMs: ${origin}/llms-full.txt`,
    `# Remote MCP Endpoint: ${origin}/mcp`,
    "",
  ].join("\n");

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
      ...CORS_HEADERS,
      ...ATTRIBUTION_HEADERS,
    },
  });
}

export async function handleSitemapXml(origin: string, env: Env): Promise<Response> {
  const manifest = await readR2Json<ManifestPayload>(env.DATA_BUCKET, r2Keys.manifest());
  const lastmod = manifest?.last_updated_utc
    ? manifest.last_updated_utc.slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  const urls: Array<{ loc: string; changefreq: string; priority: string }> = [
    { loc: `${origin}/`, changefreq: "daily", priority: "1.0" },
    { loc: `${origin}/methodology`, changefreq: "weekly", priority: "0.8" },
    { loc: `${origin}/privacy-policy`, changefreq: "monthly", priority: "0.5" },
    { loc: `${origin}/llms.txt`, changefreq: "daily", priority: "0.7" },
    { loc: `${origin}/llms-full.txt`, changefreq: "daily", priority: "0.8" },
  ];

  for (const region of manifest?.regions ?? []) {
    if (region.status !== "active") continue;
    urls.push({
      loc: `${origin}/regions/${region.id}`,
      changefreq: "daily",
      priority: "0.9",
    });
    for (const city of region.cities) {
      urls.push({
        loc: `${origin}/regions/${region.id}/${city.slug}`,
        changefreq: "daily",
        priority: "0.8",
      });
    }
  }

  const entries = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${xmlEscape(u.loc)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
    )
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      ...CORS_HEADERS,
      ...ATTRIBUTION_HEADERS,
    },
  });
}

export async function handleLlmsTxt(origin: string, env: Env): Promise<Response> {
  const manifest = await readR2Json<ManifestPayload>(env.DATA_BUCKET, r2Keys.manifest());
  const activeRegions = (manifest?.regions ?? []).filter((r) => r.status === "active");

  const lines: string[] = [
    "# Human Weather Wellness Monitor",
    "",
    "> Strictly non-commercial, open-source atmospheric exposure platform tracking physiological weather stress across climate-vulnerable regions. Updated daily from Open-Meteo (CC BY 4.0) and Copernicus CAMS.",
    "",
    `- **Disclaimer:** ${NON_CLINICAL_DISCLAIMER}`,
    `- **License & Attribution:** ${OPEN_METEO_ATTRIBUTION}`,
    `- **Last Updated (UTC):** ${manifest?.last_updated_utc ?? "pending"}`,
    `- **Live Full Digest (all 20 cities):** ${origin}/llms-full.txt`,
    "",
    "## Active Climate-Health Modules",
    "",
  ];

  for (const r of activeRegions) {
    const cityList = r.cities.map((c) => `${c.name} (${c.country})`).join(", ");
    lines.push(`- [${r.name} — ${r.index_name}](${origin}/regions/${r.id}): ${r.subtitle ?? ""}`);
    const why = WHY_IT_MATTERS[r.id];
    if (why) {
      lines.push(`  - Why it matters: ${why.summary}`);
      lines.push(`  - [${why.title}: evidence and sources](${origin}/regions/${r.id}.md)`);
    }
    lines.push(`  - Cities: ${cityList}`);
    lines.push(`  - Summary JSON: ${origin}/api/v1/regions/${r.id}/summary`);
    if (r.latest_archive_date) {
      lines.push(
        `  - Latest CSV Archive: ${origin}/api/v1/regions/${r.id}/archive/${r.latest_archive_date}.csv`
      );
    }
  }

  lines.push(
    "",
    "## REST API (JSON-First, Free, CORS Enabled)",
    "",
    `- [Platform Manifest & Freshness](${origin}/api/v1/manifest): Feed health, timestamps, region catalog, and CC BY 4.0 attribution.`,
    `- [Overview](${origin}/api/v1/pressure): All 20 cities in one file, with plain-language sentences, comparison with the 1991–2020 normal (\`vs_normal\`), and 14-day outlooks. Start here.`,
    `- [Regional Summary](${origin}/api/v1/regions/{region}/summary): Current 0–100 scores, vigilance tiers, drivers, sub-scores, and 14-day outlook.`,
    `- [City 90-Day Time Series](${origin}/api/v1/regions/{region}/series/{city}): 76d observed + 14d forecast daily metrics.`,
    `- [Raw Daily CSV Archive](${origin}/api/v1/regions/{region}/archive/{YYYY-MM-DD}.csv): Flat archival snapshot.`,
    "",
    "## Remote MCP Server (Authless Streamable HTTP)",
    "",
    `- **Endpoint:** \`${origin}/mcp\` (JSON-RPC 2.0 over POST)`,
    `- **Discovery Manifest:** ${origin}/.well-known/mcp.json`,
    "- **Tools:** `get_pressure_overview()`, `get_why_it_matters(region)`, `get_compared_to_normal(region, city)`, `list_regions()`, `get_data_freshness()`, `get_regional_health_summary(region)`, `get_city_exposure_series(region, city, days)`",
    ""
  );

  return new Response(lines.join("\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=1800",
      ...CORS_HEADERS,
      ...ATTRIBUTION_HEADERS,
    },
  });
}

/** Markdown companion to a region page. Null when the region is unknown. */
export async function handleRegionMarkdown(origin: string, regionId: string, env: Env): Promise<Response | null> {
  if (!Object.hasOwn(WHY_IT_MATTERS, regionId)) return null;
  const pressure = await readR2Json<PressurePayload>(env.DATA_BUCKET, r2Keys.pressure()).catch(() => null);
  const url = `${origin}/regions/${regionId}`;
  return new Response(whyMarkdown(origin, regionId, pressure), {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=1800",
      // Search engines should list the page itself, not this copy
      Link: `<${url}>; rel="canonical"`,
      ...CORS_HEADERS,
      ...ATTRIBUTION_HEADERS,
    },
  });
}

export async function handleLlmsFullTxt(origin: string, env: Env): Promise<Response> {
  const manifest = await readR2Json<ManifestPayload>(env.DATA_BUCKET, r2Keys.manifest());
  const activeRegions = (manifest?.regions ?? []).filter((r) => r.status === "active");

  const summaries = await Promise.all(
    activeRegions.map((r) =>
      readR2Json<RegionalSummaryPayload>(env.DATA_BUCKET, r2Keys.summary(r.id))
    )
  );

  const lines: string[] = [
    "# Human Weather Wellness Monitor — Live Atmospheric Exposure Digest",
    "",
    `- **Generated / Last Updated (UTC):** ${manifest?.last_updated_utc ?? "unknown"}`,
    `- **Run Mode:** ${manifest?.run_mode ?? "unknown"}`,
    `- **Non-Clinical Disclaimer:** ${NON_CLINICAL_DISCLAIMER}`,
    `- **Attribution (CC BY 4.0):** ${OPEN_METEO_ATTRIBUTION}`,
    `- **Remote MCP Endpoint:** ${origin}/mcp`,
    "",
  ];

  for (const summary of summaries) {
    if (!summary) continue;
    const overview = summary.regional_overview;
    const why = WHY_IT_MATTERS[summary.region_id];
    lines.push(`## ${summary.region_name} (\`${summary.region_id}\`) — ${summary.index_name}`);
    lines.push(
      `Reference Date: ${summary.reference_date_utc} UTC | Regional Mean: **${overview.mean_score === null ? "No data" : `${overview.mean_score}/100 (${overview.dominant_tier && tierLabel(summary.region_id, overview.dominant_tier)})`}** | Peak: **${overview.max_score === null ? "No data" : `${overview.highest_risk_city} (${overview.max_score})`}** | ${summary.region_id === MOSQUITO_REGION_ID ? "Favorable or Very favorable" : "High/Extreme"} Cities: ${overview.active_alerts_count}/${summary.cities.length}`
    );
    lines.push("");
    if (why) {
      lines.push(`**Why it matters:** ${why.summary} [Evidence and sources](${origin}/regions/${summary.region_id}.md)`);
      lines.push("");
    }
    lines.push("| City | Country | Score (0-100) | Tier | Primary Driver | Trend (points vs. today) | API Series |");
    lines.push("| :--- | :--- | :---: | :---: | :--- | :--- | :--- |");
    for (const c of summary.cities) {
      const seriesUrl = `${origin}/api/v1/regions/${summary.region_id}/series/${c.slug}`;
      const { risk_score: score, data_status: status, date } = c.current;
      const scoreCell =
        score === null ? "No data" : `${score.toFixed(1)}${status === "stale" ? ` (from ${date})` : ""}`;
      const trend = c.trend_10d;
      const trendCell = trend
        ? `${trend.direction} (${trend.delta_points >= 0 ? "+" : ""}${trend.delta_points.toFixed(0)}, next ${trend.days_compared}d)`
        : "n/a";
      lines.push(
        `| ${c.name} | ${c.country} | ${scoreCell} | ${c.current.tier ? tierLabel(summary.region_id, c.current.tier) : "Unavailable"} | ${c.current.primary_driver} | ${trendCell} | ${seriesUrl} |`
      );
    }
    lines.push("");
    lines.push(`- Disclaimer: ${summary.disclaimer}`);
    if (summary.region_id === MOSQUITO_REGION_ID) lines.push(`- Note: ${MOSQUITO_NOTE}`);
    lines.push(`- Summary JSON: ${origin}/api/v1/regions/${summary.region_id}/summary`);
    if (summary.latest_archive_date) {
      lines.push(
        `- Raw CSV Archive: ${origin}/api/v1/regions/${summary.region_id}/archive/${summary.latest_archive_date}.csv`
      );
    }
    lines.push("");
  }

  return new Response(lines.join("\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=1800",
      ...CORS_HEADERS,
      ...ATTRIBUTION_HEADERS,
    },
  });
}

export function handleWellKnownMcp(origin: string): Response {
  const payload = {
    name: "human-weather-wellness-mcp",
    version: "1.2.0",
    description:
      "Authless, non-commercial Streamable HTTP MCP server providing live atmospheric exposure risk summaries and 90-day city telemetry across Sahel Harmattan, South Asia Wet-Bulb Heat, Tropical Arbovirus Windows, and Urban Smoke Basins.",
    endpoint: `${origin}/mcp`,
    transport: "streamable-http",
    authentication: "none",
    documentation: `${origin}/methodology`,
    llms_txt: `${origin}/llms.txt`,
    tools: MCP_TOOL_NAMES(),
    ...MCP_ATTRIBUTION_META,
  };

  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      ...CORS_HEADERS,
      ...ATTRIBUTION_HEADERS,
    },
  });
}
