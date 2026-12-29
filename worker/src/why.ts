/** Renders the shared "why it matters" content for MCP, Markdown and pages read without JavaScript. */

import { type PageMeta, SITE_NAME, TAGLINE } from "../../schemas/page-meta";
import { MOSQUITO_NOTE, MOSQUITO_REGION_ID, tierLabel } from "../../schemas/tier-labels";
import type { PressureCity, PressurePayload } from "../../schemas/types";
import { type SourcedPoint, WHY_IT_MATTERS, type WhyItMattersContent } from "../../schemas/why-it-matters";
import { NON_CLINICAL_DISCLAIMER, OPEN_METEO_ATTRIBUTION } from "./attribution";
import { esc } from "./pages";

const STEPS_HEADING = "How the weather could lead to illness";

function sections(why: WhyItMattersContent): Array<[string, SourcedPoint[]]> {
  return [
    ...(why.steps ? [[STEPS_HEADING, why.steps] as [string, SourcedPoint[]]] : []),
    ["Well established", why.established],
    ["Less certain", why.uncertain],
    ["What can help", why.helps],
  ];
}

/** Sources are written out next to each claim, so an assistant can cite one without decoding indexes. */
export function whyJson(regionId: string) {
  const why = WHY_IT_MATTERS[regionId];
  const point = (p: SourcedPoint) => ({ text: p.text, sources: p.sources.map((i) => why.sources[i]) });
  return {
    region_id: regionId,
    title: why.title,
    summary: why.summary,
    background: point(why.intro),
    ...(why.steps ? { how_weather_could_lead_to_illness: why.steps.map(point) } : {}),
    well_established: why.established.map(point),
    less_certain: why.uncertain.map(point),
    what_can_help: why.helps.map(point),
    what_the_score_cannot_tell_you: why.scoreLimits,
    sources_checked: why.reviewed,
    page: `https://humanweatherwellness.org/regions/${regionId}`,
  };
}

function scoreText(regionId: string, c: PressureCity): string {
  return c.risk_score === null || !c.tier
    ? "No data"
    : `${Math.round(c.risk_score)}/100 (${tierLabel(regionId, c.tier)}) on ${c.date}`;
}

export function whyMarkdown(origin: string, regionId: string, pressure: PressurePayload | null): string {
  const why = WHY_IT_MATTERS[regionId];
  const region = pressure?.regions.find((r) => r.region_id === regionId);
  const point = (p: SourcedPoint) => `${p.text} ${p.sources.map((i) => `[${i + 1}]`).join("")}`;
  const lines = [`# ${why.searchTitle}`, "", `> ${why.summary}`, "", `## ${why.title}`, "", point(why.intro), ""];
  for (const [heading, points] of sections(why)) {
    lines.push(`### ${heading}`, "");
    points.forEach((p, i) => lines.push(`${heading === STEPS_HEADING ? `${i + 1}.` : "-"} ${point(p)}`));
    lines.push("");
  }
  lines.push("### What this score can't tell you", "", why.scoreLimits, "");
  if (region) {
    lines.push("## Current conditions", "", region.text, "");
    for (const c of region.cities) {
      lines.push(`- **[${c.name}, ${c.country}](${origin}/regions/${regionId}/${c.slug}):** ${scoreText(regionId, c)}`);
      if (c.vs_normal) lines.push(`  - Compared to normal: ${c.vs_normal.text}`);
    }
    if (regionId === MOSQUITO_REGION_ID) lines.push("", MOSQUITO_NOTE);
    lines.push("");
  }
  lines.push(`## Sources (checked ${why.reviewed})`, "");
  why.sources.forEach((s, i) => lines.push(`${i + 1}. [${s.label}](${encodeURI(s.url).replace(/\(/g, "%28").replace(/\)/g, "%29")})`));
  lines.push("", "---", "", `Page: ${origin}/regions/${regionId}`, "", NON_CLINICAL_DISCLAIMER, "", OPEN_METEO_ATTRIBUTION, "");
  return lines.join("\n");
}

function whyHtml(why: WhyItMattersContent): string {
  const point = (p: SourcedPoint) =>
    `${esc(p.text)} ${p.sources.map((i) => `<a href="${esc(why.sources[i].url)}">[${i + 1}]</a>`).join("")}`;
  const list = ([heading, points]: [string, SourcedPoint[]]) => {
    const tag = heading === STEPS_HEADING ? "ol" : "ul";
    return `<h3>${heading}</h3><${tag}>${points.map((p) => `<li>${point(p)}</li>`).join("")}</${tag}>`;
  };
  return [
    `<h2>${esc(why.title)}</h2><p>${point(why.intro)}</p>`,
    ...sections(why).map(list),
    `<h3>What this score can't tell you</h3><p>${esc(why.scoreLimits)}</p>`,
    `<h3>Sources</h3><ol>${why.sources.map((s) => `<li><a href="${esc(s.url)}">${esc(s.label)}</a></li>`).join("")}</ol>`,
  ].join("");
}

/** The page's main text as plain HTML. Empty for pages without any, such as the methodology. */
export function pageBody(path: string, pressure: PressurePayload | null): string {
  const [, section, regionId, citySlug] = path.split("/");
  let html: string;
  if (path === "/") {
    html = `<h1>${SITE_NAME}</h1><p>${esc(TAGLINE)}</p>${Object.entries(WHY_IT_MATTERS)
      .map(([id, why]) => {
        const region = pressure?.regions.find((r) => r.region_id === id);
        return `<h2><a href="/regions/${id}">${esc(why.searchTitle)}</a></h2>${region ? `<p>${esc(region.text)}</p>` : ""}<p>${esc(why.summary)}</p>`;
      })
      .join("")}`;
  } else if (section === "regions" && Object.hasOwn(WHY_IT_MATTERS, regionId)) {
    const why = WHY_IT_MATTERS[regionId];
    const region = pressure?.regions.find((r) => r.region_id === regionId);
    const city = region?.cities.find((c) => c.slug === citySlug);
    const regionLink = `<a href="/regions/${regionId}">${esc(why.searchTitle)}</a>`;
    if (city && region) {
      html = [
        `<h1>${esc(`${city.name}, ${city.country}: ${region.hazard.toLowerCase()}`)}</h1><p>${esc(city.text)}</p>`,
        city.vs_normal ? `<h2>Compared to normal</h2><p>${esc(city.vs_normal.text)}</p>` : "",
        `<h2>${esc(why.title)}</h2><p>${esc(why.summary)}</p><p>Evidence and sources: ${regionLink}</p>`,
      ].join("");
    } else if (citySlug) {
      html = `<h1>${esc(why.title)}</h1><p>${esc(why.summary)}</p><p>Evidence and sources: ${regionLink}</p>`;
    } else {
      const cities = region?.cities
        .map((c) => `<li><a href="/regions/${regionId}/${c.slug}">${esc(`${c.name}, ${c.country}`)}</a>: ${esc(scoreText(regionId, c))}</li>`)
        .join("");
      html = [
        `<h1>${esc(why.searchTitle)}</h1><p>${esc(why.summary)}</p>`,
        region ? `<h2>Current conditions</h2><p>${esc(region.text)}</p><ul>${cities}</ul>` : "",
        whyHtml(why),
      ].join("");
    }
  } else {
    return "";
  }
  return `<main class="prerender">${html}</main>`;
}

/** Structured data and the Markdown link for a region page. */
export function articleJsonLd(origin: string, meta: PageMeta): string {
  const regionId = meta.path.match(/^\/regions\/([a-z0-9-]+)$/)?.[1] ?? "";
  if (!Object.hasOwn(WHY_IT_MATTERS, regionId)) return "";
  const why = WHY_IT_MATTERS[regionId];
  const url = `${origin}${meta.path}`;
  const data = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": url,
    url,
    name: why.searchTitle,
    description: why.summary,
    inLanguage: "en",
    isAccessibleForFree: true,
    citation: why.sources.map((s) => ({ "@type": "CreativeWork", name: s.label, url: s.url })),
  };
  return `
    <link rel="alternate" type="text/markdown" href="${esc(url)}.md" />
    <script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}
