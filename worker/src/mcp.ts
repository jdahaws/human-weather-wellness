/**
 * Authless stateless Streamable HTTP MCP server (`POST /mcp`, JSON-RPC 2.0).
 *
 * Exposes read-only, typed tools backed directly by pre-aggregated R2 JSON files,
 * including CC BY 4.0 Open-Meteo & Copernicus attribution metadata in every tool output.
 */

import type {
  CitySeriesPayload,
  ManifestPayload,
  PressurePayload,
  RegionalSummaryPayload,
} from "../../schemas/types";
import { WHY_IT_MATTERS } from "../../schemas/why-it-matters";
import {
  ATTRIBUTION_HEADERS,
  CORS_HEADERS,
  MCP_ATTRIBUTION_META,
} from "./attribution";
import { whyJson } from "./why";
import { Env, isValidSlug, readR2Json, r2Keys } from "./r2";

const MAX_MCP_BODY_BYTES = 16 * 1024;
export const MCP_TOOL_NAMES = () => MCP_TOOLS.map((t) => t.name);
const PROTOCOL_VERSION = "2025-03-26";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const REGION_IDS = Object.keys(WHY_IT_MATTERS);

const MCP_TOOLS = [
  {
    name: "get_pressure_overview",
    description:
      "Start here for broad questions such as 'where are people under the most heat, smoke, dust or mosquito-friendly weather right now?' or 'where is it hotter or drier than normal?'. One call returns all 20 cities in all 4 regions, with why_it_matters (how the weather affects health) for each region, and a plain-language sentence, 0-100 exposure score, tier, main driver, and vs_normal (average temperature and humidity against the 1991-2020 average for the time of year) for each. vs_normal is null, or one of its values is, when no trustworthy comparison exists; say so rather than guessing. There is no normal for risk scores, wind, rain, dust or smoke. For day-by-day outlooks, call get_regional_health_summary. Regions use different formulas, so don't rank cities from different regions against each other by score. A null risk_score means missing data, NOT low risk. Measures weather exposure, not illness. In 'tropical-arbovirus', describe tiers as Unfavorable, Less favorable, Favorable and Very favorable for mosquitoes (for Low, Moderate, High and Extreme): the top tier is common in the tropics and does not predict dengue cases.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_why_it_matters",
    description:
      "Explains how the weather being measured affects people's health, with sources. Use it for 'why does this matter?', 'why is dry, dusty air dangerous?', 'what does the Harmattan have to do with meningitis?', and whenever you explain a score to someone. Covers dry, dusty air and meningitis (sahel); humid heat and heat deaths (south-asia-heat); mosquito-friendly weather and dengue, Zika and chikungunya (tropical-arbovirus); and smoke, trapped air and heart and lung disease (urban-smoke-basins). Returns a short summary, the steps from weather to illness where needed, what is well established, what is less certain, what can help, what the score can't tell you, and a link for every source. Keep the uncertain points uncertain, and cite the sources. General information, not medical advice.",
    inputSchema: {
      type: "object",
      properties: {
        region: {
          type: "string",
          enum: REGION_IDS,
          description: "Region slug. Leave out for all four.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_compared_to_normal",
    description:
      "Compares each city's latest daily average temperature and humidity with its 1991-2020 average for the time of year. Use it for 'is this unusual?', 'is it hotter or drier than normal?' and 'how does this compare to history?'. Returns a plain-language sentence, the normal values and the departures for every city, or for one region or city. A null vs_normal, or a null value in it, means no trustworthy comparison exists; say so rather than guessing. Risk scores, wind, rain, dust and smoke have no normals. It compares with an average, so it can't say whether a day set a record. For day-by-day comparisons over the past weeks, call get_city_exposure_series.",
    inputSchema: {
      type: "object",
      properties: {
        region: {
          type: "string",
          enum: REGION_IDS,
          description: "Region slug. Leave out for all four.",
        },
        city: {
          type: "string",
          description: "City slug, e.g. 'niamey'. Leave out for every city.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_regions",
    description:
      "List all configured monitoring regions (active and planned) along with their valid city slugs and latest CSV archive dates. Open-Meteo CC BY 4.0 non-commercial platform.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_data_freshness",
    description:
      "Return the platform manifest including last_updated_utc, schema_version, per-feed health flags (Open-Meteo, CAMS, climatology), and CC BY 4.0 attribution metadata.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_regional_health_summary",
    description:
      "Return current 0-100 atmospheric exposure risk scores, vigilance tiers (Low/Moderate/High/Extreme), primary drivers, component sub-scores, comparison with the 1991-2020 normal (climatology_anomaly), and 14-day outlook for every city in an active region ('sahel', 'south-asia-heat', 'tropical-arbovirus', or 'urban-smoke-basins'). A null risk_score means data is missing, NOT low risk; data_status 'stale' means the score is from an earlier date. Tracks atmospheric exposure, not clinical case counts. In 'tropical-arbovirus', describe tiers as Unfavorable, Less favorable, Favorable and Very favorable for mosquitoes (for Low, Moderate, High and Extreme): the top tier is common in the tropics and does not predict dengue cases.",
    inputSchema: {
      type: "object",
      required: ["region"],
      properties: {
        region: {
          type: "string",
          description:
            "Active region slug: 'sahel', 'south-asia-heat', 'tropical-arbovirus', or 'urban-smoke-basins'.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_city_exposure_series",
    description:
      "Return daily observed + forecast exposure time series (risk score, relative humidity, wet-bulb temperature, precipitation, wind, and CAMS dust/PM10/PM2.5/CO) for a city. Each day also has its normal temperature and humidity for the time of year (1991-2020) and the departure from it, so this answers 'has it been hotter than normal lately?'. Note: aerosol modules ('sahel', 'urban-smoke-basins') switch to met_only when CAMS forecasts end (about 4 full days ahead). A null risk_score with data_coverage 'unavailable' means data is missing, NOT low risk.",
    inputSchema: {
      type: "object",
      required: ["region", "city"],
      properties: {
        region: {
          type: "string",
          description:
            "Active region slug: 'sahel', 'south-asia-heat', 'tropical-arbovirus', or 'urban-smoke-basins'.",
        },
        city: {
          type: "string",
          description:
            "City slug within the region (e.g. 'niamey', 'jacobabad', 'manaus', 'chiang-mai'). Call list_regions for all valid slugs.",
        },
        days: {
          type: "integer",
          minimum: 7,
          maximum: 90,
          default: 30,
          description:
            "Number of most-recent timeline days to return (includes the 14-day forecast tail; 7 to 90, default 30).",
        },
      },
      additionalProperties: false,
    },
  },
];

function rpcResult(id: string | number | null, result: unknown): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id,
      result,
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...CORS_HEADERS,
        ...ATTRIBUTION_HEADERS,
      },
    }
  );
}

function rpcError(
  id: string | number | null,
  code: number,
  message: string,
  status = 200
): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id,
      error: { code, message },
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...CORS_HEADERS,
        ...ATTRIBUTION_HEADERS,
      },
    }
  );
}

function toolSuccess(payload: Record<string, unknown>) {
  const enriched = {
    ...payload,
    _meta: MCP_ATTRIBUTION_META,
  };
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(enriched, null, 2),
      },
    ],
    structuredContent: enriched,
    isError: false,
  };
}

function toolFailure(message: string) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({ error: message, _meta: MCP_ATTRIBUTION_META }, null, 2),
      },
    ],
    isError: true,
  };
}

async function executeTool(
  env: Env,
  name: string,
  args: Record<string, unknown>
): Promise<ReturnType<typeof toolSuccess> | ReturnType<typeof toolFailure>> {
  if (name === "get_pressure_overview") {
    const overview = await readR2Json<PressurePayload>(env.DATA_BUCKET, r2Keys.pressure());
    if (!overview) return toolFailure("Overview not yet published in R2.");
    // Leave out daily outlooks: they are most of the file, and the sentences already say what's changing
    return toolSuccess({
      reference_date_utc: overview.reference_date_utc,
      generated_at_utc: overview.generated_at_utc,
      note: overview.note,
      regions: overview.regions.map((r) => ({
        ...r,
        why_it_matters: WHY_IT_MATTERS[r.region_id]?.summary ?? null,
        cities: r.cities.map(({ outlook: _outlook, ...city }) => city),
      })),
    });
  }

  if (name === "get_why_it_matters") {
    const region = typeof args.region === "string" ? args.region.trim().toLowerCase() : "";
    if (region && !Object.hasOwn(WHY_IT_MATTERS, region)) {
      return toolFailure(`No explanation for region '${region}'. Use one of: ${REGION_IDS.join(", ")}.`);
    }
    return toolSuccess({ regions: (region ? [region] : REGION_IDS).map(whyJson) });
  }

  if (name === "get_compared_to_normal") {
    const region = typeof args.region === "string" ? args.region.trim().toLowerCase() : "";
    const city = typeof args.city === "string" ? args.city.trim().toLowerCase() : "";
    const overview = await readR2Json<PressurePayload>(env.DATA_BUCKET, r2Keys.pressure());
    if (!overview) return toolFailure("Overview not yet published in R2.");
    const regions = overview.regions
      .filter((r) => !region || r.region_id === region)
      .map((r) => ({
        region_id: r.region_id,
        region_name: r.region_name,
        hazard: r.hazard,
        cities: r.cities
          .filter((c) => !city || c.slug === city)
          .map((c) => ({
            slug: c.slug,
            name: c.name,
            country: c.country,
            date: c.date,
            data_status: c.data_status,
            vs_normal: c.vs_normal ?? null,
          })),
      }))
      .filter((r) => r.cities.length > 0);
    if (!regions.length) {
      return toolFailure("No matching region or city. Call list_regions for valid slugs.");
    }
    return toolSuccess({
      reference_date_utc: overview.reference_date_utc,
      note: "Average temperature and humidity against the 1991-2020 average for the time of year. Null means no trustworthy comparison exists. Risk scores, wind, rain, dust and smoke have no normals.",
      regions,
    });
  }

  if (name === "list_regions") {
    const manifest = await readR2Json<ManifestPayload>(env.DATA_BUCKET, r2Keys.manifest());
    if (!manifest) return toolFailure("Manifest not yet published in R2.");
    return toolSuccess({
      last_updated_utc: manifest.last_updated_utc,
      regions: manifest.regions.map((r) => ({
        id: r.id,
        name: r.name,
        status: r.status,
        index_name: r.index_name,
        latest_archive_date: r.latest_archive_date ?? null,
        cities: r.cities.map((c) => ({
          slug: c.slug,
          name: c.name,
          country: c.country,
        })),
      })),
    });
  }

  if (name === "get_data_freshness") {
    const manifest = await readR2Json<ManifestPayload>(env.DATA_BUCKET, r2Keys.manifest());
    if (!manifest) return toolFailure("Manifest not yet published in R2.");
    const updatedMs = Date.parse(manifest.last_updated_utc);
    const ageHours = Number.isFinite(updatedMs)
      ? Math.round(((Date.now() - updatedMs) / 3_600_000) * 10) / 10
      : null;
    const freshMax = manifest.freshness_thresholds_hours?.fresh_max ?? 30;
    const staleMax = manifest.freshness_thresholds_hours?.stale_max ?? 72;
    const freshnessState =
      ageHours === null
        ? "unknown"
        : ageHours <= freshMax
          ? "fresh"
          : ageHours <= staleMax
            ? "stale"
            : "outdated";

    return toolSuccess({
      freshness_state: freshnessState,
      age_hours: ageHours,
      manifest,
    });
  }

  if (name === "get_regional_health_summary") {
    const region = typeof args.region === "string" ? args.region.trim().toLowerCase() : "";
    if (!isValidSlug(region)) {
      return toolFailure("Invalid region slug. Use lowercase letters, numbers, and hyphens (e.g. 'sahel').");
    }
    const summary = await readR2Json<RegionalSummaryPayload>(
      env.DATA_BUCKET,
      r2Keys.summary(region)
    );
    if (!summary) {
      return toolFailure(
        `No active summary found for region '${region}'. Call list_regions to inspect available active regions.`
      );
    }
    return toolSuccess({ why_it_matters: WHY_IT_MATTERS[region]?.summary ?? null, summary });
  }

  if (name === "get_city_exposure_series") {
    const region = typeof args.region === "string" ? args.region.trim().toLowerCase() : "";
    const city = typeof args.city === "string" ? args.city.trim().toLowerCase() : "";
    const rawDays = typeof args.days === "number" ? Math.trunc(args.days) : 30;
    const days = Math.max(7, Math.min(90, Number.isFinite(rawDays) ? rawDays : 30));

    if (!isValidSlug(region) || !isValidSlug(city)) {
      return toolFailure("Invalid region or city slug.");
    }

    const series = await readR2Json<CitySeriesPayload>(
      env.DATA_BUCKET,
      r2Keys.series(region, city)
    );
    if (!series) {
      return toolFailure(
        `No exposure series found for region='${region}', city='${city}'. Call list_regions for valid slugs.`
      );
    }

    const sliced = series.points.slice(-days);
    return toolSuccess({
      region_id: series.region_id,
      why_it_matters: WHY_IT_MATTERS[series.region_id]?.summary ?? null,
      city: series.city,
      reference_date_utc: series.reference_date_utc,
      requested_days: days,
      returned_points: sliced.length,
      points: sliced,
    });
  }

  return toolFailure(`Unknown MCP tool: ${name}`);
}

export async function handleMcpRequest(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  // MCP clients GET this endpoint to open an event stream. This server has none, and the spec's
  // answer is 405: a 200 makes clients reconnect about once a second, burning the request quota.
  // Only people opening the link in a browser get the discovery banner.
  const wantsHtml = (request.headers.get("Accept") ?? "").includes("text/html");
  if (request.method === "GET" && wantsHtml) {
    return new Response(
      JSON.stringify(
        {
          name: "human-weather-wellness-mcp",
          transport: "streamable-http",
          protocol_version: PROTOCOL_VERSION,
          endpoint: "/mcp",
          usage: "Send JSON-RPC 2.0 POST requests (initialize, tools/list, tools/call).",
          tools: MCP_TOOLS.map((t) => t.name),
          ...MCP_ATTRIBUTION_META,
        },
        null,
        2
      ),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          Vary: "Accept",
          ...CORS_HEADERS,
          ...ATTRIBUTION_HEADERS,
        },
      }
    );
  }

  if (request.method !== "POST") {
    const res = rpcError(null, -32600, "Method not allowed. Use POST /mcp for JSON-RPC 2.0.", 405);
    res.headers.set("Allow", "POST, OPTIONS");
    return res;
  }

  const contentLength = Number(request.headers.get("Content-Length") || "0");
  if (contentLength > MAX_MCP_BODY_BYTES) {
    return rpcError(null, -32600, "Request body exceeds 16 KB limit.", 413);
  }

  const rawText = await request.text();
  if (rawText.length > MAX_MCP_BODY_BYTES) {
    return rpcError(null, -32600, "Request body exceeds 16 KB limit.", 413);
  }

  let body: JsonRpcRequest;
  try {
    body = JSON.parse(rawText) as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Parse error: invalid JSON body.", 400);
  }

  if (!body || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return rpcError(body?.id ?? null, -32600, "Invalid JSON-RPC 2.0 request.", 400);
  }

  // Notifications carry no id and must never get a JSON-RPC reply
  if (body.id === undefined) {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  const id = body.id ?? null;

  switch (body.method) {
    case "initialize":
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: "human-weather-wellness-mcp",
          version: "1.2.0",
        },
        instructions:
          "Read-only atmospheric exposure risk monitor (Sahel Harmattan, South Asia humid heat, tropical arbovirus climate suitability, urban smoke basins). Always preserve CC BY 4.0 Open-Meteo attribution and note that scores measure atmospheric exposure rather than clinical case counts. A null score means missing data, never low risk. For broad questions, call get_pressure_overview first. When you report a score, also say why it matters for health, using why_it_matters: for example, dry, dusty air in the Sahel matters because of meningitis as well as heart and lung disease. For the evidence and sources, call get_why_it_matters. For how conditions compare with the 1991-2020 normal, call get_compared_to_normal.",
      });

    case "ping":
      return rpcResult(id, {});

    case "tools/list":
      return rpcResult(id, { tools: MCP_TOOLS });

    case "tools/call": {
      const params = (body.params ?? {}) as Record<string, unknown>;
      const toolName = typeof params.name === "string" ? params.name : "";
      const toolArgs =
        params.arguments && typeof params.arguments === "object"
          ? (params.arguments as Record<string, unknown>)
          : {};
      if (!toolName) {
        return rpcError(id, -32602, "Missing required parameter: name");
      }
      const result = await executeTool(env, toolName, toolArgs);
      return rpcResult(id, result);
    }

    default:
      return rpcError(id, -32601, `Method not found: ${body.method}`);
  }
}
