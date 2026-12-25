/**
 * Canonical non-commercial & CC BY 4.0 attribution metadata for REST headers and MCP outputs.
 */

export const OPEN_METEO_ATTRIBUTION =
  "Weather & air quality data by Open-Meteo.com (CC BY 4.0 - strictly non-commercial); contains modified Copernicus Atmosphere Monitoring Service and Copernicus Climate Change Service information.";

export const NON_CLINICAL_DISCLAIMER =
  "Tracks atmospheric exposure risk (heat, humidity, wind, rainfall, and dust/smoke loading). Not clinical case counts or medical advice.";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": 
    "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "X-Data-License, X-Data-Attribution, X-Cache-Status",
};

export const ATTRIBUTION_HEADERS: Record<string, string> = {
  "X-Data-License": "CC-BY-4.0",
  "X-Data-Attribution": OPEN_METEO_ATTRIBUTION,
  "X-Non-Commercial": "true",
};

export const MCP_ATTRIBUTION_META = {
  license: "CC BY 4.0",
  non_commercial: true,
  attribution: OPEN_METEO_ATTRIBUTION,
  open_meteo_url: "https://open-meteo.com/en/terms",
  disclaimer: NON_CLINICAL_DISCLAIMER,
};
