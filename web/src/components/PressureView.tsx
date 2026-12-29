import { ArrowRight } from "lucide-react";
import type { PressureCity, PressurePayload, PressureRegion } from "../../../schemas/types";
import { TAGLINE } from "../../../schemas/page-meta";
import { MOSQUITO_NOTE, MOSQUITO_REGION_ID } from "../../../schemas/tier-labels";
import { WHY_IT_MATTERS } from "../../../schemas/why-it-matters";
import { formatShortDate, tierStyle, TIERS } from "../lib/tiers";
import { ShareButton } from "./ShareButton";

// Marks days scored from weather alone, after the air quality forecast ends
const HATCH =
  "repeating-linear-gradient(135deg, rgba(255,255,255,0.55) 0 2px, transparent 2px 5px)";

interface PressureViewProps {
  pressure: PressurePayload;
  onNavigate: (path: string) => void;
}

function OutlookStrip({ city, regionId }: { city: PressureCity; regionId: string }) {
  const summary = city.outlook
    .map((d) => `${formatShortDate(d.date)} ${tierStyle(d.tier, regionId).label}`)
    .join(", ");
  return (
    <div role="img" aria-label={`Outlook: ${summary}`} className="flex gap-0.5">
      {city.outlook.map((d) => {
        const weatherOnly = d.data_coverage === "met_only";
        return (
          <span
            key={d.date}
            title={`${formatShortDate(d.date)}: ${
              d.risk_score === null ? "no data" : `${Math.round(d.risk_score)}/100 ${tierStyle(d.tier, regionId).label}`
            }${weatherOnly ? " (weather only)" : ""}`}
            className="h-5 flex-1 rounded-sm"
            style={{
              backgroundColor: tierStyle(d.tier, regionId).hex,
              backgroundImage: weatherOnly ? HATCH : undefined,
            }}
          />
        );
      })}
    </div>
  );
}

function CityRow({ city, regionId, onOpen }: { city: PressureCity; regionId: string; onOpen: () => void }) {
  const tier = tierStyle(city.tier, regionId);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-[var(--color-surface-muted)] sm:grid-cols-[9rem_9rem_minmax(0,1fr)]"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-[var(--color-ink)]">{city.name}</span>
          <span className="block truncate text-[11px] text-[var(--color-ink-muted)]">
            {city.country}
            {city.data_status === "stale" && ` · from ${formatShortDate(city.date)}`}
          </span>
        </span>
        <span
          className={`justify-self-start rounded-md border px-2 py-0.5 text-xs font-semibold ${tier.bg} ${tier.text} ${tier.border}`}
        >
          {city.risk_score === null ? "No data" : `${Math.round(city.risk_score)} ${tier.label}`}
        </span>
        <span className="col-span-2 sm:col-span-1">
          <OutlookStrip city={city} regionId={regionId} />
        </span>
      </button>
    </li>
  );
}

function RegionCard({ region, onNavigate }: { region: PressureRegion; onNavigate: (path: string) => void }) {
  const path = `/regions/${region.region_id}`;
  const days = region.cities[0].outlook;
  return (
    <section
      id={`pressure-${region.region_id}`}
      aria-label={`${region.hazard}, ${region.place}`}
      className="surface-card flex flex-col rounded-2xl p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-serif text-xl font-bold text-[var(--color-ink)]">{region.hazard}</h3>
          <p className="text-xs font-medium text-[#8f3d1e]">
            {region.place[0].toUpperCase() + region.place.slice(1)}
          </p>
        </div>
        <ShareButton
          text={`${region.hazard} in ${region.place}: ${region.text}`}
          path={path}
          subject={`${region.hazard} in ${region.place}`}
        />
      </div>
      <p className="mt-2.5 text-sm leading-relaxed text-[var(--color-ink)]">{region.text}</p>
      {WHY_IT_MATTERS[region.region_id] && (
        <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink-muted)]">
          {WHY_IT_MATTERS[region.region_id].summary}
        </p>
      )}
      {region.region_id === MOSQUITO_REGION_ID && (
        <p className="mt-2 text-xs leading-relaxed text-[var(--color-ink-muted)]">{MOSQUITO_NOTE}</p>
      )}
      <ul className="-mx-2 mt-3">
        {region.cities.map((city) => (
          <CityRow key={city.slug} city={city} regionId={region.region_id} onOpen={() => onNavigate(`${path}/${city.slug}`)} />
        ))}
      </ul>
      {days.length > 0 && (
        <p className="mt-1 text-right text-[11px] text-[var(--color-ink-muted)]">
          Bars run {formatShortDate(days[0].date)} to {formatShortDate(days[days.length - 1].date)}
        </p>
      )}
      <button
        type="button"
        onClick={() => onNavigate(path)}
        className="mt-auto inline-flex items-center gap-1 self-start pt-3 text-sm font-semibold text-[#8f3d1e] underline-offset-2 hover:underline"
      >
        {WHY_IT_MATTERS[region.region_id] ? "Map, charts and why it matters" : "Map and charts"}
        <ArrowRight className="h-4 w-4" />
      </button>
    </section>
  );
}

export function PressureView({ pressure, onNavigate }: PressureViewProps) {
  return (
    <div className="space-y-6">
      <section>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h2 className="font-serif text-3xl font-bold text-[var(--color-ink)]">This week's pressure</h2>
          <ShareButton text={TAGLINE} path="/" subject="this page" />
        </div>
        <p className="mt-2 max-w-3xl text-base leading-relaxed text-[var(--color-ink)]">{TAGLINE}</p>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--color-ink-muted)]">
          {TIERS.map((t) => (
            <span key={t} className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: tierStyle(t, "").hex }} />
              {t}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-3 w-3 rounded-sm bg-[#59616c]"
              style={{ backgroundImage: HATCH }}
            />
            Weather only, after the air quality forecast ends
          </span>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {pressure.regions.map((region) => (
          <RegionCard key={region.region_id} region={region} onNavigate={onNavigate} />
        ))}
      </div>

      <p className="max-w-3xl text-xs leading-relaxed text-[var(--color-ink-muted)]">
        Scores show weather and air exposure, not illness. Each region uses its own formula, so scores
        can't be compared between regions. Each city is represented by a single point, which is too broad
        for local decisions.
      </p>
    </div>
  );
}
