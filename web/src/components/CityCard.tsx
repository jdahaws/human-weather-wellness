import { MOSQUITO_REGION_ID } from "../../../schemas/tier-labels";
import type { CitySummary } from "../../../schemas/types";
import { normalShort } from "../lib/normal";
import { tierStyle, trendMeta } from "../lib/tiers";

interface CityCardProps {
  city: CitySummary;
  regionId: string;
  indexModule: string;
  selected: boolean;
  onSelect: () => void;
}

function getCardMetrics(city: CitySummary, indexModule: string) {
  const m = city.current.metrics;
  if (indexModule === "wet_bulb_v1") {
    return [
      { label: "Max Tw", val: m.wet_bulb_max_c != null ? `${m.wet_bulb_max_c.toFixed(1)}` : "—", unit: "°C" },
      { label: "Night Min", val: m.temp_min_c != null ? `${m.temp_min_c.toFixed(0)}` : "—", unit: "°C" },
      { label: "Peak T", val: m.temp_max_c != null ? `${m.temp_max_c.toFixed(0)}` : "—", unit: "°C" },
    ];
  }
  if (indexModule === "arbovirus_v1") {
    return [
      { label: "Mean T", val: m.temp_mean_c != null ? `${m.temp_mean_c.toFixed(1)}` : "—", unit: "°C" },
      { label: "14d Rain", val: m.precip_14d_mm != null ? `${Math.round(m.precip_14d_mm)}` : "—", unit: "mm" },
      { label: "Mean RH", val: m.rh_mean_pct != null ? `${Math.round(m.rh_mean_pct)}` : "—", unit: "%" },
    ];
  }
  if (indexModule === "smoke_basin_v1") {
    return [
      { label: "PM2.5", val: m.pm25_mean_ugm3 != null ? `${Math.round(m.pm25_mean_ugm3)}` : "—", unit: "µg" },
      { label: "CO", val: m.co_mean_ugm3 != null ? `${Math.round(m.co_mean_ugm3)}` : "—", unit: "µg" },
      { label: "Wind", val: m.wind_speed_mean_kmh != null ? `${m.wind_speed_mean_kmh.toFixed(0)}` : "—", unit: "km/h" },
    ];
  }
  // Default: harmattan_v1
  return [
    { label: "Min RH", val: m.rh_min_pct != null ? `${m.rh_min_pct.toFixed(0)}` : "—", unit: "%" },
    { label: "Dust", val: m.dust_mean_ugm3 != null ? `${Math.round(m.dust_mean_ugm3)}` : "—", unit: "µg" },
    { label: "Wind", val: m.wind_speed_mean_kmh != null ? `${Math.round(m.wind_speed_mean_kmh)}` : "—", unit: "km/h" },
  ];
}

export function CityCard({ city, regionId, indexModule, selected, onSelect }: CityCardProps) {
  const tier = tierStyle(city.current.tier, regionId);
  const trend = trendMeta(city.trend_10d?.direction);
  const roundedDelta = Math.round(city.trend_10d?.delta_points ?? 0);
  const displayDelta = roundedDelta === 0 ? "0" : roundedDelta > 0 ? `+${roundedDelta}` : `${roundedDelta}`;
  const cardMetrics = getCardMetrics(city, indexModule);
  const versusNormal = normalShort(city.climatology_anomaly);

  return (
    <button
      id={`city-card-${city.slug}`}
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`surface-card group relative flex w-full flex-col justify-between rounded-2xl p-4 text-left transition-all ${
        selected
          ? "border-[#8f3d1e] bg-[#fffdf9] ring-2 ring-[#8f3d1e]"
          : "hover:border-[var(--color-border-strong)] hover:bg-[#fffefa]"
      }`}
    >
      <div>
        {/* Mosquito labels are too long to sit beside the name in the five-column layout */}
        <div
          className={`flex items-start justify-between gap-2 ${
            regionId === MOSQUITO_REGION_ID ? "lg:flex-col" : ""
          }`}
        >
          <div className="min-w-0 max-w-full">
            <h3 className="truncate text-base font-bold text-[var(--color-ink)]">{city.name}</h3>
            <p className="truncate text-xs text-[var(--color-ink-muted)]">{city.country}</p>
            {city.current.data_status === "stale" && (
              <p className="text-[11px] font-semibold text-[#925506]">Data from {city.current.date}</p>
            )}
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${tier.bg} ${tier.text} ${tier.border}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${tier.dot}`} />
            {tier.label}
          </span>
        </div>

        {/* Score + 10-day Trend */}
        <div className="mt-4 flex items-end justify-between">
          <div className="flex items-baseline gap-1.5">
            <span className="tabular-nums font-mono text-3xl font-semibold tracking-tight text-[var(--color-ink)]">
              {city.current.risk_score !== null ? Math.round(city.current.risk_score) : "—"}
            </span>
            <span className="font-mono text-xs text-[var(--color-ink-muted)]">/ 100</span>
          </div>
          <div className={`flex items-center gap-1 text-xs font-semibold ${trend.toneClass}`}>
            <span aria-hidden="true" className="text-sm">
              {trend.symbol}
            </span>
            <span>
              {trend.label}
              {city.trend_10d && ` (${displayDelta}, next ${city.trend_10d.days_compared}d)`}
            </span>
          </div>
        </div>

        {/* Score Progress Bar */}
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-surface-muted)]">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width:
                city.current.risk_score !== null
                  ? `${Math.max(4, Math.min(100, city.current.risk_score))}%`
                  : "0%",
              backgroundColor: tier.barHex,
            }}
          />
        </div>

        {/* Primary Atmospheric Driver */}
        <div className="mt-3 rounded-lg bg-[var(--color-surface-muted)]/80 px-2.5 py-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-ink-muted)]">
            Primary Driver
          </div>
          <div className="mt-0.5 truncate text-xs font-semibold text-[var(--color-ink)]">
            {city.current.primary_driver}
          </div>
        </div>

        {versusNormal && (
          <div className="mt-2.5 px-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-ink-muted)]">
              Compared to normal
            </div>
            <div className="mt-0.5 text-xs font-semibold text-[var(--color-ink)]">{versusNormal}</div>
          </div>
        )}
      </div>

      {/* Region-Aware Compact Telemetry Row */}
      <dl className="mt-3.5 grid grid-cols-3 gap-2 border-t border-[var(--color-border)]/70 pt-3 text-[11px]">
        {cardMetrics.map((item) => (
          <div key={item.label}>
            <dt className="text-[var(--color-ink-muted)]">{item.label}</dt>
            <dd className="tabular-nums font-mono font-semibold text-[var(--color-ink)]">
              {item.val}
              <span className="font-sans text-[10px] font-normal text-[var(--color-ink-muted)]">
                {item.val !== "—" ? item.unit : ""}
              </span>
            </dd>
          </div>
        ))}
      </dl>

      {/* Pointer toward the charts below, where the cards sit in one row */}
      {selected && (
        <span
          aria-hidden="true"
          className="absolute -bottom-2.5 left-1/2 hidden h-4 w-4 -translate-x-1/2 rotate-45 border-b-[3px] border-r-[3px] border-[#8f3d1e] bg-[#fffdf9] lg:block"
        />
      )}
    </button>
  );
}
