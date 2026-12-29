import { CORS_HEADERS } from "./attribution";
import { handleMcpRequest } from "./mcp";
import { handlePage, isPagePath } from "./pages";
import {
  Env,
  errorResponse,
  isValidDate,
  isValidSlug,
  jsonResponse,
  r2Keys,
  serveR2Object,
  withEdgeCache,
} from "./r2";
import {
  handleLlmsFullTxt,
  handleLlmsTxt,
  handleRegionMarkdown,
  handleRobotsTxt,
  handleSitemapXml,
  handleWellKnownMcp,
} from "./seo";

// Public key that proves to the MCP Registry that this domain may publish server.json
const MCP_REGISTRY_AUTH = "v=MCPv1; k=ed25519; p=vnQkYRaAM6snovDJtVZRHCdeKIbxOa8ib9iSyDhLkPo=\n";

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx?: ExecutionContext
  ): Promise<Response> {
    const url = new URL(request.url);
    const { pathname, origin } = url;

    // CORS preflight for REST & MCP
    if (request.method === "OPTIONS" && (pathname.startsWith("/api/") || pathname === "/mcp")) {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // Dynamic SEO & GEO discovery endpoints
    if (request.method === "GET" || request.method === "HEAD") {
      if (pathname === "/robots.txt") {
        return handleRobotsTxt(origin);
      }
      if (pathname === "/sitemap.xml") {
        return withEdgeCache(request, ctx, () => handleSitemapXml(origin, env));
      }
      if (pathname === "/llms.txt") {
        return withEdgeCache(request, ctx, () => handleLlmsTxt(origin, env));
      }
      if (pathname === "/llms-full.txt") {
        return withEdgeCache(request, ctx, () => handleLlmsFullTxt(origin, env));
      }
      const markdownMatch = pathname.match(/^\/regions\/([a-z0-9-]+)\.md$/);
      if (markdownMatch) {
        return withEdgeCache(
          request,
          ctx,
          async () =>
            (await handleRegionMarkdown(origin, markdownMatch[1], env)) ??
            errorResponse(404, "not_found", "Unknown region.")
        );
      }
      if (pathname === "/.well-known/mcp-registry-auth") {
        return new Response(MCP_REGISTRY_AUTH, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }
      if (pathname === "/.well-known/mcp.json") {
        return handleWellKnownMcp(origin);
      }
    }

    // Remote Streamable HTTP MCP endpoint
    if (pathname === "/mcp" || pathname === "/mcp/") {
      return handleMcpRequest(request, env);
    }

    // Lightweight health endpoint
    if (pathname === "/api/v1/healthz") {
      return jsonResponse({ status: "ok", service: "human-weather-wellness" }, 200, {
        "Cache-Control": "no-store",
      });
    }

    // REST API v1 (GET / HEAD only)
    if (pathname.startsWith("/api/v1/")) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "REST endpoints are read-only (GET).");
      }

      // GET /api/v1/manifest
      if (pathname === "/api/v1/manifest") {
        return serveR2Object(request, ctx, env.DATA_BUCKET, r2Keys.manifest(), {
          contentType: "application/json; charset=utf-8",
          cacheControl: "public, max-age=300",
        });
      }

      // GET /api/v1/pressure
      if (pathname === "/api/v1/pressure") {
        return serveR2Object(request, ctx, env.DATA_BUCKET, r2Keys.pressure(), {
          contentType: "application/json; charset=utf-8",
          cacheControl: "public, max-age=3600",
        });
      }

      // GET /api/v1/regions/:region/summary
      const summaryMatch = pathname.match(/^\/api\/v1\/regions\/([^/]+)\/summary$/);
      if (summaryMatch) {
        const region = summaryMatch[1].toLowerCase();
        if (!isValidSlug(region)) {
          return errorResponse(400, "invalid_region", "Invalid region slug.");
        }
        return serveR2Object(request, ctx, env.DATA_BUCKET, r2Keys.summary(region), {
          contentType: "application/json; charset=utf-8",
          cacheControl: "public, max-age=3600",
        });
      }

      // GET /api/v1/regions/:region/series/:city
      const seriesMatch = pathname.match(/^\/api\/v1\/regions\/([^/]+)\/series\/([^/]+)$/);
      if (seriesMatch) {
        const region = seriesMatch[1].toLowerCase();
        const city = seriesMatch[2].toLowerCase();
        if (!isValidSlug(region) || !isValidSlug(city)) {
          return errorResponse(400, "invalid_parameter", "Invalid region or city slug.");
        }
        return serveR2Object(request, ctx, env.DATA_BUCKET, r2Keys.series(region, city), {
          contentType: "application/json; charset=utf-8",
          cacheControl: "public, max-age=3600",
        });
      }

      // GET /api/v1/regions/:region/archive/:date.csv
      const archiveMatch = pathname.match(
        /^\/api\/v1\/regions\/([^/]+)\/archive\/([^/]+)\.csv$/
      );
      if (archiveMatch) {
        const region = archiveMatch[1].toLowerCase();
        const dateStr = archiveMatch[2];
        if (!isValidSlug(region) || !isValidDate(dateStr)) {
          return errorResponse(
            400,
            "invalid_parameter",
            "Expected valid region slug and YYYY-MM-DD archive date."
          );
        }
        return serveR2Object(request, ctx, env.DATA_BUCKET, r2Keys.archiveCsv(region, dateStr), {
          contentType: "text/csv; charset=utf-8",
          cacheControl: "public, max-age=86400, immutable",
          downloadFilename: `${region}_${dateStr}.csv`,
        });
      }

      return errorResponse(404, "not_found", `Unknown API route: ${pathname}`);
    }

    // Fallback to Cloudflare Static Assets binding (SPA frontend)
    if (env.ASSETS) {
      if ((request.method === "GET" || request.method === "HEAD") && isPagePath(pathname)) {
        return handlePage(request, env, env.ASSETS);
      }
      return env.ASSETS.fetch(request);
    }

    return errorResponse(404, "not_found", "Static assets binding is not configured.");
  },
};
