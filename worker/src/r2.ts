import { ATTRIBUTION_HEADERS, CORS_HEADERS } from "./attribution";

export interface Env {
  DATA_BUCKET: R2Bucket;
  ASSETS?: Fetcher;
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidSlug(value: string): boolean {
  return SLUG_RE.test(value);
}

export function isValidDate(value: string): boolean {
  return DATE_RE.test(value);
}

export const r2Keys = {
  manifest: () => "v1/manifest.json",
  pressure: () => "v1/pressure.json",
  summary: (region: string) => `v1/regions/${region}/summary.json`,
  series: (region: string, city: string) => `v1/regions/${region}/series/${city}_90d.json`,
  archiveCsv: (region: string, date: string) => `v1/regions/${region}/archive/${date}.csv`,
};

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...ATTRIBUTION_HEADERS,
      ...extraHeaders,
    },
  });
}

export function errorResponse(status: number, error: string, detail?: string): Response {
  return jsonResponse(
    {
      error,
      ...(detail ? { detail } : {}),
    },
    status,
    { "Cache-Control": "no-store" }
  );
}

export async function readR2Json<T>(bucket: R2Bucket, key: string): Promise<T | null> {
  const obj = await bucket.get(key);
  if (!obj) return null;
  return (await obj.json()) as T;
}

function getDefaultCache(): Cache | null {
  try {
    const cacheStorage = caches as unknown as { default?: Cache };
    return cacheStorage?.default ?? null;
  } catch {
    return null;
  }
}

/**
 * Edge-cache GET responses. The key drops the query string, which no route uses, so adding
 * `?x=random` can't force extra R2 reads. Only 200 responses are stored.
 */
export async function withEdgeCache(
  request: Request,
  ctx: ExecutionContext | undefined,
  build: () => Promise<Response>
): Promise<Response> {
  const cache = request.method === "GET" ? getDefaultCache() : null;
  if (!cache) return build();

  const url = new URL(request.url);
  const cacheKey = new Request(`${url.origin}${url.pathname}`, { method: "GET" });

  const cached = await cache.match(cacheKey);
  if (cached) {
    const hit = new Response(cached.body, cached);
    hit.headers.set("X-Cache-Status", "HIT");
    return hit;
  }

  const response = await build();
  if (response.status === 200) {
    const store = cache.put(cacheKey, response.clone());
    if (ctx) ctx.waitUntil(store);
    else await store;
  }
  return response;
}

export async function serveR2Object(
  request: Request,
  ctx: ExecutionContext | undefined,
  bucket: R2Bucket,
  key: string,
  options: {
    contentType: string;
    cacheControl: string;
    downloadFilename?: string;
  }
): Promise<Response> {
  return withEdgeCache(request, ctx, async () => {
    const obj = await bucket.get(key);
    if (!obj) {
      return errorResponse(404, "not_found", `Resource not found for key ${key}`);
    }

    const headers = new Headers({
      "Content-Type": options.contentType,
      "Cache-Control": options.cacheControl,
      "X-Cache-Status": "MISS",
      ...CORS_HEADERS,
      ...ATTRIBUTION_HEADERS,
    });

    if (obj.httpEtag) {
      headers.set("ETag", obj.httpEtag);
    }
    if (options.downloadFilename) {
      headers.set(
        "Content-Disposition",
        `attachment; filename="${options.downloadFilename}"`
      );
    }

    return new Response(obj.body, { status: 200, headers });
  });
}
