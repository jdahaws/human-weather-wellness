import { AlertCircle, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  CitySeriesPayload,
  ManifestPayload,
  RegionalSummaryPayload,
} from "../../schemas/types";
import {
  fetchCitySeries,
  fetchManifest,
  fetchRegionalSummary,
} from "./api/client";
import { CityCard } from "./components/CityCard";
import { CityDetailPanel } from "./components/CityDetailPanel";
import { Footer } from "./components/Footer";
import { HeaderBar } from "./components/HeaderBar";
import { MethodologyMcpTab } from "./components/MethodologyMcpTab";
import { PrivacyPolicyPage } from "./components/PrivacyPolicyPage";
import { RegionMap } from "./components/RegionMap";
import { type ActiveTab, parseInitialRoute, syncSeoHead } from "./lib/seo";
import { tierStyle } from "./lib/tiers";

const MODULE_NUMBERS: Record<string, string> = {
  sahel: "Module 1",
  "south-asia-heat": "Module 2",
  "tropical-arbovirus": "Module 3",
  "urban-smoke-basins": "Module 4",
};

export default function App() {
  const initial = parseInitialRoute();
  const [activeRegionId, setActiveRegionId] = useState(initial.regionId);
  const [activeTab, setActiveTab] = useState<ActiveTab>(initial.tab);

  const [manifest, setManifest] = useState<ManifestPayload | null>(null);
  const [summary, setSummary] = useState<RegionalSummaryPayload | null>(null);
  const [selectedCitySlug, setSelectedCitySlug] = useState<string>(initial.citySlug ?? "");
  const [series, setSeries] = useState<CitySeriesPayload | null>(null);

  const [dataSource, setDataSource] = useState<"worker_api" | "local_fallback">("worker_api");
  const [loading, setLoading] = useState(true);
  const [loadingSeries, setLoadingSeries] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load manifest + active regional summary
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([fetchManifest(), fetchRegionalSummary(activeRegionId)])
      .then(([manifestRes, summaryRes]) => {
        if (cancelled) return;
        setManifest(manifestRes.data);
        setSummary(summaryRes.data);
        setDataSource(summaryRes.source);
        if (summaryRes.data.cities.length > 0) {
          setSelectedCitySlug((prev) =>
            summaryRes.data.cities.some((c) => c.slug === prev)
              ? prev
              : summaryRes.data.cities[0].slug
          );
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load atmospheric data.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeRegionId]);

  // Load 90-day time series for selected city
  useEffect(() => {
    if (!selectedCitySlug) return;
    let cancelled = false;
    setLoadingSeries(true);

    fetchCitySeries(activeRegionId, selectedCitySlug)
      .then((res) => {
        if (!cancelled) {
          setSeries(res.data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSeries(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSeries(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeRegionId, selectedCitySlug]);

  const regionSummary = summary?.region_id === activeRegionId ? summary : null;
  const selectedCity =
    regionSummary?.cities.find((c) => c.slug === selectedCitySlug) ??
    regionSummary?.cities[0] ??
    null;

  // Keep browser URL, document title, meta description, and canonical synced for SEO
  useEffect(() => {
    syncSeoHead({
      tab: activeTab,
      regionId: activeRegionId,
      regionName: regionSummary?.region_name,
      indexName: regionSummary?.index_name,
      citySlug: selectedCity?.slug ?? null,
      cityName: selectedCity?.name,
      cityCountry: selectedCity?.country,
      riskScore: selectedCity?.current.risk_score,
      tier: selectedCity?.current.tier,
    });
  }, [activeTab, activeRegionId, regionSummary, selectedCity]);

  const overviewTier = summary ? tierStyle(summary.regional_overview.dominant_tier) : null;
  const moduleLabel = MODULE_NUMBERS[activeRegionId] ?? "Active Module";

  return (
    <div className="flex min-h-screen flex-col">
      <HeaderBar
        manifest={manifest}
        activeRegionId={activeRegionId}
        onSelectRegion={(id) => {
          setActiveRegionId(id);
          setSelectedCitySlug("");
        }}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        dataSource={dataSource}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {error && activeTab === "monitor" && (
          <div className="mb-6 flex items-start gap-3 rounded-xl border border-[#eab9bc] bg-[#fce9ea] p-4 text-sm text-[#8e1a20]">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <div className="font-semibold">Unable to load telemetry payload</div>
              <p className="mt-0.5 text-xs">{error}</p>
            </div>
          </div>
        )}

        {activeTab === "methodology" ? (
          <MethodologyMcpTab manifest={manifest} />
        ) : activeTab === "privacy" ? (
          <PrivacyPolicyPage onBackToMonitor={() => setActiveTab("monitor")} />
        ) : loading || !summary ? (
          <div className="surface-card flex h-72 items-center justify-center rounded-2xl text-sm text-[var(--color-ink-muted)]">
            Loading regional atmospheric exposure summary…
          </div>
        ) : (
          <div className="space-y-6">
            {/* Regional Executive Strip */}
            <section className="surface-card rounded-2xl p-5">
              <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[#8f3d1e]">
                      {moduleLabel} · {summary.index_name}
                    </span>
                    {overviewTier && (
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${overviewTier.bg} ${overviewTier.text} ${overviewTier.border}`}
                      >
                        Regional Mean:{" "}
                        {summary.regional_overview.mean_score !== null
                          ? `${summary.regional_overview.mean_score.toFixed(1)} (${summary.regional_overview.dominant_tier})`
                          : "No data"}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-ink-muted)]">
                    {summary.disclaimer}
                  </p>
                </div>

                <dl className="grid shrink-0 grid-cols-3 gap-3 sm:gap-5">
                  <div className="rounded-xl bg-[var(--color-surface-muted)]/75 px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium text-[var(--color-ink-muted)]">
                      Peak Exposure
                    </dt>
                    <dd className="mt-0.5 tabular-nums font-mono text-lg font-bold text-[var(--color-ink)]">
                      {summary.regional_overview.max_score !== null
                        ? Math.round(summary.regional_overview.max_score)
                        : "—"}
                    </dd>
                    <div className="text-[11px] text-[var(--color-ink-muted)]">
                      {summary.regional_overview.highest_risk_city}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--color-surface-muted)]/75 px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium text-[var(--color-ink-muted)]">
                      High/Extreme Cities
                    </dt>
                    <dd className="mt-0.5 flex items-center gap-1.5 tabular-nums font-mono text-lg font-bold text-[var(--color-ink)]">
                      <ShieldAlert className="h-4 w-4 text-[#a71e25]" />
                      {summary.regional_overview.active_alerts_count} / {summary.cities.length}
                    </dd>
                    <div className="text-[11px] text-[var(--color-ink-muted)]">Score ≥ 50</div>
                  </div>
                  <div className="rounded-xl bg-[var(--color-surface-muted)]/75 px-3.5 py-2.5">
                    <dt className="text-[11px] font-medium text-[var(--color-ink-muted)]">
                      Reference Day
                    </dt>
                    <dd className="mt-0.5 tabular-nums font-mono text-sm font-bold text-[var(--color-ink)]">
                      {summary.reference_date_utc}
                    </dd>
                    <div className="text-[11px] text-[var(--color-ink-muted)]">UTC Calendar</div>
                  </div>
                </dl>
              </div>
            </section>

            {/* Region-Aware Spatial Corridor Map */}
            <RegionMap
              regionId={summary.region_id}
              regionName={summary.region_name}
              cities={summary.cities}
              selectedSlug={selectedCity?.slug ?? ""}
              onSelectCity={setSelectedCitySlug}
            />

            {/* Overview Grid: 5 Regional City Cards */}
            <section aria-label={`${summary.region_name} city overview cards`}>
              <div className="mb-3 flex items-baseline justify-between">
                <h2 className="font-serif text-lg font-bold text-[var(--color-ink)]">
                  Monitoring Cities (Ranked by Current Atmospheric Stress)
                </h2>
                <span className="font-mono text-xs text-[var(--color-ink-muted)]">
                  Select a city to inspect 90-day curves
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
                {summary.cities.map((city) => (
                  <CityCard
                    key={city.slug}
                    city={city}
                    indexModule={summary.index_module}
                    selected={city.slug === selectedCity?.slug}
                    onSelect={() => setSelectedCitySlug(city.slug)}
                  />
                ))}
              </div>
            </section>

            {/* Selected City Detail View */}
            {selectedCity && (
              <CityDetailPanel
                regionId={activeRegionId}
                indexModule={summary.index_module}
                indexName={summary.index_name}
                city={selectedCity}
                series={series}
                loadingSeries={loadingSeries}
                latestArchiveDate={summary.latest_archive_date}
                usingFallback={dataSource === "local_fallback"}
              />
            )}
          </div>
        )}
      </main>

      <Footer manifest={manifest} onOpenPrivacy={() => setActiveTab("privacy")} />
    </div>
  );
}
