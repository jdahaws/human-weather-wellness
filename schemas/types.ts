export type RiskTier = "Low" | "Moderate" | "High" | "Extreme";
export type DataCoverage = "full" | "met_only" | "unavailable";
export type DataStatus = "ok" | "stale" | "unavailable";
export type FeedHealth = "ok" | "degraded" | "unavailable" | "disabled" | "mock";
export type RegionStatus = "active" | "planned";
export type TrendDirection = "rising" | "falling" | "steady";

export interface AttributionSource {
  name: string;
  license: string;
  notice: string;
  url: string;
}

export interface AttributionBlock {
  license: string;
  non_commercial: boolean;
  open_meteo: string;
  sources: AttributionSource[];
}

export interface FeedStatusEntry {
  status: FeedHealth;
  checked_at_utc: string;
  detail?: string;
}

export interface CityCatalogEntry {
  slug: string;
  name: string;
  country: string;
  country_code?: string;
  lat: number;
  lon: number;
}

export interface RegionCatalogEntry {
  id: string;
  name: string;
  short_name: string;
  subtitle?: string;
  status: RegionStatus;
  index_module: string;
  index_name: string;
  last_updated_utc?: string | null;
  latest_archive_date?: string | null;
  available_archives?: string[];
  cities: CityCatalogEntry[];
}

export interface ManifestPayload {
  schema_version: string;
  generated_at_utc: string;
  last_updated_utc: string;
  run_mode: "live" | "mock";
  freshness_thresholds_hours: {
    fresh_max: number;
    stale_max: number;
  };
  sources_used: string[];
  feed_status: Record<string, FeedStatusEntry>;
  attribution: AttributionBlock;
  regions: RegionCatalogEntry[];
}

export interface ComponentScore {
  key: string;
  label: string;
  weight_pct: number;
  score: number | null;
}

export interface DailyMetrics {
  rh_min_pct: number | null;
  rh_mean_pct: number | null;
  temp_min_c: number | null;
  temp_max_c: number | null;
  temp_mean_c?: number | null;
  diurnal_swing_c: number | null;
  wet_bulb_max_c?: number | null;
  wet_bulb_mean_c?: number | null;
  precip_sum_mm?: number | null;
  precip_14d_mm?: number | null;
  wind_speed_mean_kmh: number | null;
  wind_dir_dominant_deg: number | null;
  harmattan_wind_hours: number | null;
  consecutive_harmattan_days: number | null;
  streak_days?: number | null;
  pm10_mean_ugm3: number | null;
  pm10_max_ugm3: number | null;
  pm25_mean_ugm3: number | null;
  dust_mean_ugm3: number | null;
  dust_max_ugm3: number | null;
  co_mean_ugm3?: number | null;
  uv_index_max: number | null;
}

export interface OutlookDay {
  date: string;
  day_offset: number;
  risk_score: number | null;
  tier: RiskTier | null;
  data_coverage: DataCoverage;
  rh_min_pct: number | null;
  pm10_mean_ugm3: number | null;
  pm25_mean_ugm3?: number | null;
  dust_mean_ugm3: number | null;
  wet_bulb_max_c?: number | null;
  precip_sum_mm?: number | null;
}

/** One day against the 1991-2020 average for the time of year. Null means it can't be compared. */
export interface NormalComparison {
  temp_normal_c: number | null;
  temp_departure_c: number | null;
  /** e.g. "near normal", "warmer than normal", "much cooler than normal" */
  temp_comparison: string | null;
  rh_normal_pct: number | null;
  rh_departure_pts: number | null;
  rh_comparison: string | null;
}

export interface CitySummary {
  slug: string;
  name: string;
  country: string;
  country_code?: string;
  lat: number;
  lon: number;
  current: {
    date: string;
    data_status: DataStatus;
    risk_score: number | null;
    tier: RiskTier | null;
    data_coverage: DataCoverage;
    primary_driver: string;
    drivers: string[];
    sub_scores: Record<string, number | null>;
    components: ComponentScore[];
    metrics: DailyMetrics;
  };
  trend_10d: {
    direction: TrendDirection;
    delta_points: number;
    days_compared: number;
    peak_score: number;
    peak_date: string;
  } | null;
  climatology_anomaly: Partial<NormalComparison> & {
    text?: string | null;
    baseline_period: string | null;
    rh_zscore: number | null;
    temp_zscore: number | null;
    wind_zscore: number | null;
    risk_p50_baseline: number | null;
    risk_p90_baseline: number | null;
  };
  outlook_14d: OutlookDay[];
}

export interface RegionalSummaryPayload {
  schema_version: string;
  region_id: string;
  region_name: string;
  index_module: string;
  index_name: string;
  generated_at_utc: string;
  reference_date_utc: string;
  latest_archive_date?: string | null;
  disclaimer: string;
  attribution: AttributionBlock;
  regional_overview: {
    mean_score: number | null;
    max_score: number | null;
    highest_risk_city: string;
    dominant_tier: RiskTier | null;
    active_alerts_count: number;
  };
  cities: CitySummary[];
}

export interface SeriesPoint extends Partial<NormalComparison> {
  date: string;
  kind: "observed" | "forecast";
  data_coverage: DataCoverage;
  risk_score: number | null;
  tier: RiskTier | null;
  clim_p10: number | null;
  clim_p50: number | null;
  clim_p90: number | null;
  rh_min_pct: number | null;
  rh_mean_pct: number | null;
  temp_min_c: number | null;
  temp_max_c: number | null;
  temp_mean_c?: number | null;
  diurnal_swing_c: number | null;
  wet_bulb_max_c?: number | null;
  wet_bulb_mean_c?: number | null;
  precip_sum_mm?: number | null;
  precip_14d_mm?: number | null;
  wind_speed_mean_kmh: number | null;
  wind_dir_dominant_deg: number | null;
  pm10_mean_ugm3: number | null;
  pm25_mean_ugm3: number | null;
  dust_mean_ugm3: number | null;
  co_mean_ugm3?: number | null;
  uv_index_max: number | null;
}

export interface CitySeriesPayload {
  schema_version: string;
  region_id: string;
  index_module: string;
  generated_at_utc: string;
  reference_date_utc: string;
  attribution: AttributionBlock;
  city: CityCatalogEntry;
  points: SeriesPoint[];
}

export interface PressureCity {
  slug: string;
  name: string;
  country: string;
  date: string;
  data_status: DataStatus;
  risk_score: number | null;
  tier: RiskTier | null;
  primary_driver: string;
  /** One shareable sentence that names its dates. */
  text: string;
  vs_normal?: (NormalComparison & { text: string; baseline_period: string }) | null;
  outlook: Pick<OutlookDay, "date" | "risk_score" | "tier" | "data_coverage">[];
}

export interface PressureRegion {
  region_id: string;
  region_name: string;
  short_name: string;
  /** Plain-language name of what is measured, e.g. "Humid heat". */
  hazard: string;
  /** Plain-language place, e.g. "South Asia". Reads naturally after "in". */
  place: string;
  reference_date_utc: string;
  text: string;
  cities: PressureCity[];
}

/** v1/pressure.json: every region in one small file. */
export interface PressurePayload {
  schema_version: string;
  generated_at_utc: string;
  reference_date_utc: string;
  note: string;
  attribution: AttributionBlock;
  regions: PressureRegion[];
}
