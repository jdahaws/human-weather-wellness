import type {
  CitySeriesPayload,
  ManifestPayload,
  PressurePayload,
  RegionalSummaryPayload,
} from "../../../schemas/types";

export interface FetchResult<T> {
  data: T;
  source: "worker_api" | "local_fallback";
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, "") || "";

async function fetchJsonWithFallback<T>(
  apiPath: string,
  fallbackPath: string
): Promise<FetchResult<T>> {
  const apiUrl = `${API_BASE}${apiPath}`;
  try {
    const res = await fetch(apiUrl, { headers: { Accept: "application/json" } });
    if (res.ok) {
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        return { data: (await res.json()) as T, source: "worker_api" };
      }
    }
  } catch {
    // Fall through to local dev JSON fallback when Worker isn't running locally
  }

  if (import.meta.env.DEV) {
    const fb = await fetch(fallbackPath, { headers: { Accept: "application/json" } });
    if (fb.ok) {
      return { data: (await fb.json()) as T, source: "local_fallback" };
    }
  }

  throw new Error(`Unable to fetch ${apiPath}. Ensure the Cloudflare Worker is running or seed local mock-data.`);
}

export function fetchManifest(): Promise<FetchResult<ManifestPayload>> {
  return fetchJsonWithFallback<ManifestPayload>(
    "/api/v1/manifest",
    "/mock-data/v1/manifest.json"
  );
}

export function fetchPressure(): Promise<FetchResult<PressurePayload>> {
  return fetchJsonWithFallback<PressurePayload>("/api/v1/pressure", "/mock-data/v1/pressure.json");
}

export function fetchRegionalSummary(region: string): Promise<FetchResult<RegionalSummaryPayload>> {
  return fetchJsonWithFallback<RegionalSummaryPayload>(
    `/api/v1/regions/${encodeURIComponent(region)}/summary`,
    `/mock-data/v1/regions/${encodeURIComponent(region)}/summary.json`
  );
}

export function fetchCitySeries(
  region: string,
  city: string
): Promise<FetchResult<CitySeriesPayload>> {
  return fetchJsonWithFallback<CitySeriesPayload>(
    `/api/v1/regions/${encodeURIComponent(region)}/series/${encodeURIComponent(city)}`,
    `/mock-data/v1/regions/${encodeURIComponent(region)}/series/${encodeURIComponent(city)}_90d.json`
  );
}

export function archiveDownloadUrl(
  region: string,
  archiveDate: string,
  usingFallback: boolean
): string {
  if (usingFallback && import.meta.env.DEV) {
    return `/mock-data/v1/regions/${encodeURIComponent(region)}/archive/${encodeURIComponent(archiveDate)}.csv`;
  }
  return `${API_BASE}/api/v1/regions/${encodeURIComponent(region)}/archive/${encodeURIComponent(archiveDate)}.csv`;
}
