import { Check, Code2, Copy, Download, Info } from "lucide-react";
import { useMemo, useState } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CitySeriesPayload, CitySummary, DataCoverage } from "../../../schemas/types";
import { archiveDownloadUrl } from "../api/client";
import { MOSQUITO_REGION_ID } from "../../../schemas/tier-labels";
import { formatShortDate, tierStyle, trendMeta } from "../lib/tiers";
import { normalSentence, normalShareSuffix } from "../lib/normal";
import { ShareButton } from "./ShareButton";

interface CityDetailPanelProps {
  regionId: string;
  indexModule: string;
  indexName: string;
  city: CitySummary;
  series: CitySeriesPayload | null;
  loadingSeries: boolean;
  latestArchiveDate: string | null | undefined;
  /** Sentence to share; absent until the overview loads. */
  shareText?: string;
  usingFallback: boolean;
}

interface ChartDatum {
  date: string;
  shortDate: string;
  kind: "observed" | "forecast";
  data_coverage: DataCoverage;
  risk_observed: number | null;
  risk_forecast_full: number | null;
  risk_forecast_met: number | null;
  clim_range: [number, number] | null;
  clim_p50: number | null;
  rh_min_pct: number | null;
  rh_mean_pct: number | null;
  temp_min_c: number | null;
  temp_max_c: number | null;
  temp_mean_c: number | null;
  wet_bulb_max_c: number | null;
  precip_sum_mm: number | null;
  precip_14d_mm: number | null;
  wind_speed_mean_kmh: number | null;
  dust_mean_ugm3: number | null;
  pm10_mean_ugm3: number | null;
  pm25_mean_ugm3: number | null;
  co_scaled: number | null;
}

const COMPONENT_COLORS = ["#a71e25", "#c94a16", "#c67b12", "#3d6b7d"];

function formatCoords(lat: number, lon: number): string {
  const latStr = lat >= 0 ? `${lat.toFixed(2)}°N` : `${Math.abs(lat).toFixed(2)}°S`;
  const lonStr = lon >= 0 ? `${lon.toFixed(2)}°E` : `${Math.abs(lon).toFixed(2)}°W`;
  return `${latStr}, ${lonStr}`;
}

export function CityDetailPanel({
  regionId,
  indexModule,
  indexName,
  city,
  series,
  loadingSeries,
  latestArchiveDate,
  shareText,
  usingFallback,
}: CityDetailPanelProps) {
  const [windowDays, setWindowDays] = useState<30 | 60 | 90>(60);
  const [copiedApi, setCopiedApi] = useState(false);

  const tier = tierStyle(city.current.tier, regionId);
  const trend = trendMeta(city.trend_10d?.direction);
  const { metrics, sub_scores } = city.current;
  const components =
    Array.isArray(city.current.components) && city.current.components.length > 0
      ? city.current.components
      : Object.entries(sub_scores ?? {}).map(([key, score]) => ({
          key,
          label: key.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()),
          weight_pct: 25,
          score,
        }));

  const chartData = useMemo<ChartDatum[]>(() => {
    if (!series) return [];
    const pts = series.points.slice(-windowDays);
    const lastObsIdx = pts.reduce((acc, p, i) => (p.kind === "observed" ? i : acc), -1);
    const lastFullFcIdx = pts.reduce(
      (acc, p, i) => (p.kind === "forecast" && p.data_coverage === "full" ? i : acc),
      -1
    );

    return pts.map((p, idx) => {
      const isObserved = p.kind === "observed";
      const isForecastFull = p.kind === "forecast" && p.data_coverage === "full";
      const isForecastMet = p.kind === "forecast" && p.data_coverage === "met_only";

      return {
        date: p.date,
        shortDate: formatShortDate(p.date),
        kind: p.kind,
        data_coverage: p.data_coverage,
        risk_observed: isObserved ? p.risk_score : null,
        risk_forecast_full: isForecastFull || idx === lastObsIdx ? p.risk_score : null,
        risk_forecast_met: isForecastMet || idx === lastFullFcIdx ? p.risk_score : null,
        clim_range: p.clim_p10 !== null && p.clim_p90 !== null ? [p.clim_p10, p.clim_p90] : null,
        clim_p50: p.clim_p50,
        rh_min_pct: p.rh_min_pct,
        rh_mean_pct: p.rh_mean_pct,
        temp_min_c: p.temp_min_c,
        temp_max_c: p.temp_max_c,
        temp_mean_c: p.temp_mean_c ?? null,
        wet_bulb_max_c: p.wet_bulb_max_c ?? null,
        precip_sum_mm: p.precip_sum_mm ?? null,
        precip_14d_mm: p.precip_14d_mm ?? null,
        wind_speed_mean_kmh: p.wind_speed_mean_kmh,
        dust_mean_ugm3: p.dust_mean_ugm3,
        pm10_mean_ugm3: p.pm10_mean_ugm3,
        pm25_mean_ugm3: p.pm25_mean_ugm3,
        co_scaled: p.co_mean_ugm3 != null ? Math.round(p.co_mean_ugm3 / 10) : null,
      };
    });
  }, [series, windowDays]);

  const refDateLabel = series ? formatShortDate(series.reference_date_utc) : undefined;
  const metOnlyStart = chartData.find(
    (d) => d.kind === "forecast" && d.data_coverage === "met_only"
  )?.shortDate;
  const chartEnd = chartData.length ? chartData[chartData.length - 1].shortDate : undefined;

  const origin = typeof window !== "undefined" ? window.location.origin : "https://your-domain.org";
  const seriesApiUrl = `${origin}/api/v1/regions/${regionId}/series/${city.slug}`;
  const csvHref = latestArchiveDate
    ? archiveDownloadUrl(regionId, latestArchiveDate, usingFallback)
    : null;

  const handleCopyApi = async () => {
    try {
      await navigator.clipboard.writeText(`curl -s "${seriesApiUrl}" | jq .`);
      setCopiedApi(true);
      setTimeout(() => setCopiedApi(false), 1800);
    } catch {
      // Clipboard blocked in headless mode
    }
  };

  // Module-aware KPI stat tiles
  const kpiTiles = useMemo(() => {
    // Peak over the days scored the same way as today, so the number is comparable with today's score
    const peakTile = {
      label: "Forecast Peak",
      value: city.trend_10d ? `${Math.round(city.trend_10d.peak_score)}/100` : "—",
      sub: city.trend_10d
        ? `${formatShortDate(city.trend_10d.peak_date)} · within next ${city.trend_10d.days_compared} days`
        : "Not enough comparable forecast days",
    };

    if (indexModule === "wet_bulb_v1") {
      return [
        {
          label: "Peak Stull Wet-Bulb",
          value: metrics.wet_bulb_max_c != null ? `${metrics.wet_bulb_max_c.toFixed(1)}°C` : "—",
          sub: `Mean Tw ${metrics.wet_bulb_mean_c?.toFixed(1) ?? "—"}°C · RH ${metrics.rh_mean_pct?.toFixed(0) ?? "—"}%`,
        },
        {
          label: "Overnight Low (Tmin)",
          value: metrics.temp_min_c != null ? `${metrics.temp_min_c.toFixed(1)}°C` : "—",
          sub: `Daytime Peak ${metrics.temp_max_c?.toFixed(1) ?? "—"}°C · UV ${metrics.uv_index_max?.toFixed(1) ?? "—"}`,
        },
        {
          label: "Heatwave Streak",
          value: metrics.streak_days != null ? `${metrics.streak_days}d` : "—",
          sub: "Tw ≥ 26.5°C or Tmax ≥ 39°C",
        },
        peakTile,
      ];
    }

    if (indexModule === "arbovirus_v1") {
      return [
        {
          label: "Mean Temperature",
          value: metrics.temp_mean_c != null ? `${metrics.temp_mean_c.toFixed(1)}°C` : "—",
          sub: `Band 25–32°C · ${metrics.temp_min_c?.toFixed(0) ?? "—"}–${metrics.temp_max_c?.toFixed(0) ?? "—"}°C`,
        },
        {
          label: "14-Day Rainfall",
          value: metrics.precip_14d_mm != null ? `${Math.round(metrics.precip_14d_mm)} mm` : "—",
          sub: `Today ${metrics.precip_sum_mm?.toFixed(1) ?? "—"} mm · Optimal 40–190mm`,
        },
        {
          label: "Suitability Streak",
          value: metrics.streak_days != null ? `${metrics.streak_days}d` : "—",
          sub: `Mean RH ${metrics.rh_mean_pct?.toFixed(0) ?? "—"}%`,
        },
        peakTile,
      ];
    }

    if (indexModule === "smoke_basin_v1") {
      return [
        {
          label: "Fine Smoke PM2.5",
          value: metrics.pm25_mean_ugm3 != null ? `${Math.round(metrics.pm25_mean_ugm3)} µg/m³` : "—",
          sub: `CO ${metrics.co_mean_ugm3 != null ? Math.round(metrics.co_mean_ugm3) : "—"} µg/m³ · PM10 ${metrics.pm10_mean_ugm3 != null ? Math.round(metrics.pm10_mean_ugm3) : "—"}`,
        },
        {
          label: "Basin Ventilation",
          value: metrics.wind_speed_mean_kmh != null ? `${metrics.wind_speed_mean_kmh.toFixed(1)} km/h` : "—",
          sub: `${metrics.streak_days ?? "—"}d calm stagnation streak (≤8 km/h)`,
        },
        {
          label: "Inversion Swing (ΔT)",
          value: metrics.diurnal_swing_c != null ? `${metrics.diurnal_swing_c.toFixed(1)}°C` : "—",
          sub: `Rain ${metrics.precip_sum_mm?.toFixed(1) ?? "—"} mm · ${metrics.temp_min_c?.toFixed(0) ?? "—"}–${metrics.temp_max_c?.toFixed(0) ?? "—"}°C`,
        },
        peakTile,
      ];
    }

    // Default: harmattan_v1
    return [
      {
        label: "Minimum Humidity",
        value: metrics.rh_min_pct !== null ? `${metrics.rh_min_pct.toFixed(0)}%` : "—",
        sub: `Daily mean ${metrics.rh_mean_pct?.toFixed(0) ?? "—"}%`,
      },
      {
        label: "Harmattan Persistence",
        value: metrics.streak_days != null ? `${metrics.streak_days}d` : "—",
        sub: `${metrics.harmattan_wind_hours ?? "—"}h N/NE · ${metrics.wind_dir_dominant_deg ?? "—"}°`,
      },
      {
        label: "Diurnal Swing (ΔT)",
        value: metrics.diurnal_swing_c !== null ? `${metrics.diurnal_swing_c.toFixed(1)}°C` : "—",
        sub: `${metrics.temp_min_c ?? "—"}°C – ${metrics.temp_max_c ?? "—"}°C`,
      },
      peakTile,
    ];
  }, [indexModule, metrics, city.trend_10d]);

  const versusNormal = normalSentence(city.climatology_anomaly);
  const hasMetOnlyTail = Boolean(metOnlyStart);
  const hasClimatology = chartData.some((d) => d.clim_range !== null);

  return (
    <section
      id="city-detail-panel"
      aria-label={`${city.name} detailed telemetry`}
      className="surface-card rounded-2xl border-[#8f3d1e] p-5 ring-2 ring-[#8f3d1e] sm:p-6"
    >
      {/* Detail Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-border)] pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-serif text-2xl font-bold text-[var(--color-ink)]">
              {city.name}, {city.country}
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-semibold ${tier.bg} ${tier.text} ${tier.border}`}
            >
              <span className={`h-2 w-2 rounded-full ${tier.dot}`} />
              {city.current.risk_score !== null
                ? `${tier.label} ${regionId === MOSQUITO_REGION_ID ? "for mosquitoes" : "Vigilance"} · ${city.current.risk_score.toFixed(1)}/100`
                : "Data unavailable"}
              {city.current.data_status === "stale" && ` · from ${city.current.date}`}
            </span>
          </div>
          <p className="mt-1 font-mono text-xs text-[var(--color-ink-muted)]">
            {formatCoords(city.lat, city.lon)} · Ref {city.current.date} UTC · Trend:{" "}
            <span className={`font-semibold ${trend.toneClass}`}>
              {trend.symbol} {trend.label}
              {city.trend_10d &&
                ` over next ${city.trend_10d.days_compared}d (peak ${city.trend_10d.peak_score.toFixed(0)} on ${city.trend_10d.peak_date})`}
            </span>
          </p>
          {versusNormal && (
            <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[var(--color-ink)]">
              <strong>Compared to normal:</strong> {versusNormal}{" "}
              <span className="text-xs text-[var(--color-ink-muted)]">
                Daily averages, against 1991–2020 for the time of year.
              </span>
            </p>
          )}
        </div>

        {/* Time Window Selector */}
        <div className="flex flex-wrap items-center gap-2">
          {shareText && (
            <ShareButton text={shareText + normalShareSuffix(city.climatology_anomaly)} path={`/regions/${regionId}/${city.slug}`} subject={city.name} />
          )}
          <span className="text-xs font-medium text-[var(--color-ink-muted)]">Window:</span>
          <div className="inline-flex rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-0.5">
            {([30, 60, 90] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setWindowDays(days)}
                className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                  windowDays === days
                    ? "bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs"
                    : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                }`}
              >
                {days}d
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Data-Driven Sub-score Breakdown + Module KPI Tiles */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-ink-muted)]">
            Index Component Contributions
          </h3>
          <div className="mt-3 space-y-2.5">
            {components.map((item, idx) => (
              <div key={item.key}>
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-[var(--color-ink)]">
                    {item.label} ({item.weight_pct}%)
                  </span>
                  <span className="tabular-nums font-mono font-semibold text-[var(--color-ink)]">
                    {item.score !== null ? `${item.score.toFixed(0)}/100` : "N/A"}
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-surface-muted)]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${item.score !== null ? Math.max(2, item.score) : 0}%`,
                      backgroundColor: COMPONENT_COLORS[idx % COMPONENT_COLORS.length],
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
          <ul className="mt-3.5 space-y-1 text-xs text-[var(--color-ink-muted)]">
            {city.current.drivers.map((drv, i) => (
              <li key={i} className="flex items-start gap-1.5">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#8f3d1e]" />
                <span>{drv}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:col-span-7">
          {kpiTiles.map((tile) => (
            <div key={tile.label} className="rounded-xl border border-[var(--color-border)] bg-[#fbf9f5] p-3">
              <div className="text-[11px] font-medium text-[var(--color-ink-muted)]">{tile.label}</div>
              <div className="mt-1 tabular-nums font-mono text-lg font-semibold text-[var(--color-ink)]">
                {tile.value}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--color-ink-muted)]">{tile.sub}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Synchronized Charts */}
      <div className="mt-6 space-y-6">
        {loadingSeries ? (
          <div className="flex h-64 items-center justify-center rounded-xl border border-[var(--color-border)] bg-[#faf7f1] text-sm text-[var(--color-ink-muted)]">
            Loading 90-day synchronized telemetry…
          </div>
        ) : (
          <>
            {/* Chart 1: Composite Risk Score, plus a climatology band once measured baselines exist */}
            <div className="rounded-xl border border-[var(--color-border)] bg-[#fdfbf7] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[var(--color-ink)]">
                    1. {indexName} (0–100){hasClimatology && " & 1991–2020 Climatology Envelope"}
                  </h3>
                  <p className="text-xs text-[var(--color-ink-muted)]">
                    {hasClimatology && "Shaded band shows the ERA5-Land P10–P90 seasonal norm. "}
                    {hasMetOnlyTail
                      ? "The grey area uses weather-only scoring, after the air quality forecast ends. Its scores aren't directly comparable with earlier days."
                      : "All forecast days use the same weather-based scoring."}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--color-ink-muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-4 bg-[#a71e25]" /> Observed
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#c94a16]" />{" "}
                    {hasMetOnlyTail ? "Forecast (with air quality)" : "Forecast"}
                  </span>
                  {hasMetOnlyTail && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-0.5 w-4 border-t-2 border-dotted border-[#59616c]" /> Outlook (weather only)
                    </span>
                  )}
                </div>
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={chartData}
                    syncId="city-telemetry"
                    margin={{ top: 8, right: 16, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 4" stroke="#e4dfd4" />
                    <XAxis dataKey="shortDate" tick={{ fontSize: 11, fill: "#59616c" }} minTickGap={24} />
                    <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fontSize: 11, fill: "#59616c" }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#ffffff",
                        borderColor: "#dfd9cc",
                        borderRadius: "10px",
                        fontSize: "12px",
                      }}
                    />
                    {metOnlyStart && chartEnd && (
                      <ReferenceArea x1={metOnlyStart} x2={chartEnd} fill="#e7e2d7" fillOpacity={0.38} />
                    )}
                    {refDateLabel && (
                      <ReferenceLine
                        x={refDateLabel}
                        stroke="#1b2026"
                        strokeDasharray="3 3"
                        label={{
                          value: "Today UTC",
                          position: "insideTopLeft",
                          fill: "#1b2026",
                          fontSize: 10,
                          fontWeight: 600,
                        }}
                      />
                    )}
                    <ReferenceLine y={50} stroke="#c94a16" strokeOpacity={0.3} strokeDasharray="2 4" />
                    <ReferenceLine y={75} stroke="#a71e25" strokeOpacity={0.3} strokeDasharray="2 4" />

                    {hasClimatology && (
                      <Area
                        type="monotone"
                        dataKey="clim_range"
                        name="1991–2020 P10–P90"
                        fill="#d9cdb8"
                        fillOpacity={0.42}
                        stroke="none"
                        isAnimationActive={false}
                      />
                    )}
                    {hasClimatology && (
                      <Line
                        type="monotone"
                        dataKey="clim_p50"
                        name="Climatology P50"
                        stroke="#9c8f78"
                        strokeWidth={1.25}
                        strokeDasharray="4 4"
                        dot={false}
                        isAnimationActive={false}
                      />
                    )}
                    <Line
                      type="monotone"
                      dataKey="risk_observed"
                      name="Observed Risk"
                      stroke="#a71e25"
                      strokeWidth={2.5}
                      dot={false}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="risk_forecast_full"
                      name="Forecast (Full)"
                      stroke="#c94a16"
                      strokeWidth={2.3}
                      strokeDasharray="6 3"
                      dot={false}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                    {hasMetOnlyTail && (
                      <Line
                        type="monotone"
                        dataKey="risk_forecast_met"
                        name="Outlook (weather only)"
                        stroke="#4b5563"
                        strokeWidth={2}
                        strokeDasharray="2 4"
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Chart 2: Module-Tailored Synchronized Physical Drivers */}
            <SecondaryDriverChart
              indexModule={indexModule}
              chartData={chartData}
              refDateLabel={refDateLabel}
            />
          </>
        )}
      </div>

      {/* Raw CSV Download + JSON API Snippet */}
      <div className="mt-6 flex flex-col justify-between gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)]/60 p-4 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
            <Code2 className="h-3.5 w-3.5 text-[#8f3d1e]" />
            JSON-First API Endpoint ({city.name} 90-Day Series)
          </div>
          <code className="mt-1.5 block overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 font-mono text-xs text-[var(--color-ink)]">
            GET {seriesApiUrl}
          </code>
          <p className="mt-1.5 flex items-center gap-1 text-[11px] text-[var(--color-ink-muted)]">
            <Info className="h-3 w-3 shrink-0" />
            Edge-cached JSON served directly from Cloudflare R2 with CC BY 4.0 attribution headers.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            id="copy-api-snippet-btn"
            type="button"
            onClick={handleCopyApi}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-3 py-2 text-xs font-semibold text-[var(--color-ink)] transition-colors hover:bg-[#f6f3ec]"
          >
            {copiedApi ? <Check className="h-3.5 w-3.5 text-[#176450]" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedApi ? "Copied curl" : "Copy curl"}
          </button>

          {csvHref && (
            <a
              id="download-csv-archive-link"
              href={csvHref}
              download={`${regionId}_${latestArchiveDate}.csv`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1b2026] px-3.5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90"
            >
              <Download className="h-3.5 w-3.5" />
              Raw CSV Archive ({latestArchiveDate})
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

function SecondaryDriverChart({
  indexModule,
  chartData,
  refDateLabel,
}: {
  indexModule: string;
  chartData: ChartDatum[];
  refDateLabel?: string;
}) {
  if (indexModule === "wet_bulb_v1") {
    return (
      <div className="rounded-xl border border-[var(--color-border)] bg-[#fdfbf7] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--color-ink)]">
              2. Stull Wet-Bulb Peak (°C), Overnight Low (°C) &amp; Daytime High (°C)
            </h3>
            <p className="text-xs text-[var(--color-ink-muted)]">
              Synchronized hover cursor · Dashed crimson line marks 27.5°C wet-bulb high physiological heat threshold
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--color-ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-[#a71e25]" /> Peak Wet-Bulb Tw (°C)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-[#c67b12]" /> Daytime Tmax (°C)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-[#1d6f8a]" /> Overnight Tmin (°C)
            </span>
          </div>
        </div>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} syncId="city-telemetry" margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 4" stroke="#e4dfd4" />
              <XAxis dataKey="shortDate" tick={{ fontSize: 11, fill: "#59616c" }} minTickGap={24} />
              <YAxis domain={[10, 50]} tick={{ fontSize: 11, fill: "#59616c" }} unit="°C" />
              <Tooltip contentStyle={{ backgroundColor: "#ffffff", borderColor: "#dfd9cc", borderRadius: "10px", fontSize: "12px" }} />
              {refDateLabel && <ReferenceLine x={refDateLabel} stroke="#1b2026" strokeDasharray="3 3" />}
              <ReferenceLine y={27.5} stroke="#a71e25" strokeDasharray="4 4" strokeOpacity={0.55} />
              <Area type="monotone" dataKey="wet_bulb_max_c" name="Peak Wet-Bulb Tw (°C)" fill="#e89a87" fillOpacity={0.28} stroke="#a71e25" strokeWidth={2.2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="temp_max_c" name="Daytime Tmax (°C)" stroke="#c67b12" strokeWidth={1.8} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="temp_min_c" name="Overnight Tmin (°C)" stroke="#1d6f8a" strokeWidth={2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  if (indexModule === "arbovirus_v1") {
    return (
      <div className="rounded-xl border border-[var(--color-border)] bg-[#fdfbf7] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--color-ink)]">
              2. Mean Temperature (°C) &amp; Relative Humidity (%) vs. 14-Day Lagged Rainfall (mm)
            </h3>
            <p className="text-xs text-[var(--color-ink-muted)]">
              Synchronized hover cursor · Dashed green line marks 28.5°C peak Aedes thermal transmission optimum
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--color-ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-[#1f7a63]" /> Mean Temp (°C)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-[#1d6f8a]" /> 14d Rain (mm)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-[#c67b12]" /> Daily Rain (mm)
            </span>
          </div>
        </div>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} syncId="city-telemetry" margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 4" stroke="#e4dfd4" />
              <XAxis dataKey="shortDate" tick={{ fontSize: 11, fill: "#59616c" }} minTickGap={24} />
              <YAxis yAxisId="temp" domain={[14, 38]} tick={{ fontSize: 11, fill: "#1f7a63" }} unit="°C" />
              <YAxis yAxisId="rain" orientation="right" tick={{ fontSize: 11, fill: "#1d6f8a" }} unit="mm" />
              <Tooltip contentStyle={{ backgroundColor: "#ffffff", borderColor: "#dfd9cc", borderRadius: "10px", fontSize: "12px" }} />
              {refDateLabel && <ReferenceLine yAxisId="temp" x={refDateLabel} stroke="#1b2026" strokeDasharray="3 3" />}
              <ReferenceLine yAxisId="temp" y={28.5} stroke="#1f7a63" strokeDasharray="4 4" strokeOpacity={0.55} />
              <Area yAxisId="rain" type="monotone" dataKey="precip_14d_mm" name="14-Day Cumulative Rain (mm)" fill="#93c5d8" fillOpacity={0.28} stroke="#1d6f8a" strokeWidth={1.8} dot={false} isAnimationActive={false} />
              <Bar yAxisId="rain" dataKey="precip_sum_mm" name="Daily Rainfall (mm)" fill="#d69538" fillOpacity={0.55} isAnimationActive={false} />
              <Line yAxisId="temp" type="monotone" dataKey="temp_mean_c" name="Mean Temperature (°C)" stroke="#1f7a63" strokeWidth={2.3} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  if (indexModule === "smoke_basin_v1") {
    return (
      <div className="rounded-xl border border-[var(--color-border)] bg-[#fdfbf7] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--color-ink)]">
              2. Basin Ventilation Wind (km/h) vs. Fine Smoke PM2.5 (µg/m³) &amp; CO Tracer
            </h3>
            <p className="text-xs text-[var(--color-ink-muted)]">
              Synchronized hover cursor · Dashed blue line marks 8 km/h calm stagnation trap; CAMS smoke curves end when the air quality forecast does (about 4 days)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--color-ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-[#1d6f8a]" /> Wind (km/h)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-[#a71e25]" /> PM2.5 (µg/m³)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-[#c67b12]" /> CO (×10 µg/m³)
            </span>
          </div>
        </div>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} syncId="city-telemetry" margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 4" stroke="#e4dfd4" />
              <XAxis dataKey="shortDate" tick={{ fontSize: 11, fill: "#59616c" }} minTickGap={24} />
              <YAxis yAxisId="wind" domain={[0, 25]} tick={{ fontSize: 11, fill: "#1d6f8a" }} />
              <YAxis yAxisId="smoke" orientation="right" tick={{ fontSize: 11, fill: "#a71e25" }} />
              <Tooltip contentStyle={{ backgroundColor: "#ffffff", borderColor: "#dfd9cc", borderRadius: "10px", fontSize: "12px" }} />
              {refDateLabel && <ReferenceLine yAxisId="wind" x={refDateLabel} stroke="#1b2026" strokeDasharray="3 3" />}
              <ReferenceLine yAxisId="wind" y={8} stroke="#1d6f8a" strokeDasharray="4 4" strokeOpacity={0.55} />
              <Area yAxisId="smoke" type="monotone" dataKey="pm25_mean_ugm3" name="PM2.5 (µg/m³)" fill="#df9b93" fillOpacity={0.3} stroke="#a71e25" strokeWidth={2.2} dot={false} isAnimationActive={false} />
              <Line yAxisId="smoke" type="monotone" dataKey="co_scaled" name="CO Tracer (×10 µg/m³)" stroke="#c67b12" strokeWidth={1.7} dot={false} isAnimationActive={false} />
              <Line yAxisId="wind" type="monotone" dataKey="wind_speed_mean_kmh" name="Mean Wind Speed (km/h)" stroke="#1d6f8a" strokeWidth={2.2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  // Default: harmattan_v1
  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[#fdfbf7] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--color-ink)]">
            2. Relative Humidity (%) vs. Mineral Dust, PM10 &amp; PM2.5 (µg/m³)
          </h3>
          <p className="text-xs text-[var(--color-ink-muted)]">
            Synchronized hover cursor · Dashed cyan line marks 20% RH aridity threshold; CAMS aerosol lines end when the air quality forecast does (about 4 days)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--color-ink-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#1d6f8a]" /> Min RH (%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#c67b12]" /> Dust (µg/m³)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#a71e25]" /> PM10 (µg/m³)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#6b4e71]" /> PM2.5 (µg/m³)
          </span>
        </div>
      </div>

      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} syncId="city-telemetry" margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 4" stroke="#e4dfd4" />
            <XAxis dataKey="shortDate" tick={{ fontSize: 11, fill: "#59616c" }} minTickGap={24} />
            <YAxis yAxisId="rh" domain={[0, 100]} tick={{ fontSize: 11, fill: "#1d6f8a" }} unit="%" />
            <YAxis yAxisId="pm" orientation="right" tick={{ fontSize: 11, fill: "#8f3d1e" }} />
            <Tooltip contentStyle={{ backgroundColor: "#ffffff", borderColor: "#dfd9cc", borderRadius: "10px", fontSize: "12px" }} />
            {refDateLabel && <ReferenceLine yAxisId="rh" x={refDateLabel} stroke="#1b2026" strokeDasharray="3 3" />}
            <ReferenceLine yAxisId="rh" y={20} stroke="#1d6f8a" strokeDasharray="4 4" strokeOpacity={0.55} />
            <Area yAxisId="pm" type="monotone" dataKey="dust_mean_ugm3" name="Mineral Dust (µg/m³)" fill="#e5a93c" fillOpacity={0.22} stroke="#c67b12" strokeWidth={1.75} dot={false} isAnimationActive={false} />
            <Line yAxisId="pm" type="monotone" dataKey="pm10_mean_ugm3" name="PM10 (µg/m³)" stroke="#a71e25" strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line yAxisId="pm" type="monotone" dataKey="pm25_mean_ugm3" name="PM2.5 (µg/m³)" stroke="#6b4e71" strokeWidth={1.5} dot={false} isAnimationActive={false} />
            <Line yAxisId="rh" type="monotone" dataKey="rh_min_pct" name="Min Relative Humidity (%)" stroke="#1d6f8a" strokeWidth={2.25} dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
