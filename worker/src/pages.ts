import { type PageMeta, SITE_NAME, pageMeta } from "../../schemas/page-meta";
import type { PressurePayload } from "../../schemas/types";
import { Env, readR2Json, r2Keys } from "./r2";
import { articleJsonLd, pageBody } from "./why";

const PAGE_RE = /^\/(?:$|methodology\/?$|privacy-policy\/?$|regions\/)/;
const EMPTY_ROOT = '<div id="root"></div>';
const SHARE_BLOCK_RE = /<!-- share:start -->[\s\S]*?<!-- share:end -->/;

export function isPagePath(pathname: string): boolean {
  return PAGE_RE.test(pathname);
}

export function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function shareTags(origin: string, meta: PageMeta): string {
  const title = esc(meta.title);
  const description = esc(meta.description);
  const url = esc(origin + meta.path);
  const image = esc(`${origin}/og-card.png`);
  return [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join("\n    ");
}

/**
 * Serve the site's HTML with this URL's own preview tags and main text. Link previews and most AI
 * crawlers don't run JavaScript, so without this they would see the same empty page everywhere.
 * React replaces the text when it starts.
 */
export async function handlePage(request: Request, env: Env, assets: Fetcher): Promise<Response> {
  const url = new URL(request.url);
  // A plain request, so a conditional header can't produce a 304 with no HTML to rewrite
  const [asset, pressure] = await Promise.all([
    assets.fetch(new Request(url.toString())),
    readR2Json<PressurePayload>(env.DATA_BUCKET, r2Keys.pressure()).catch(() => null),
  ]);
  if (asset.status !== 200 || !asset.headers.get("Content-Type")?.includes("text/html")) return asset;

  const meta = pageMeta(url.pathname, pressure);
  const tags = shareTags(url.origin, meta) + articleJsonLd(url.origin, meta);
  const html = (await asset.text())
    .replace(SHARE_BLOCK_RE, () => tags)
    .replace(EMPTY_ROOT, () => `<div id="root">${pageBody(meta.path, pressure)}</div>`);
  const headers = new Headers(asset.headers);
  headers.delete("ETag"); // it describes the file before rewriting
  headers.delete("Content-Length");
  return new Response(request.method === "HEAD" ? null : html, { status: 200, headers });
}
