import { MOSQUITO_NOTE, MOSQUITO_REGION_ID } from "../../schemas/tier-labels";
import { AlertCircle, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  CitySeriesPayload,
  ManifestPayload,
  PressurePayload,
  RegionalSummaryPayload,
} from "../../schemas/types";
import {
  fetchCitySeries,
  fetchManifest,
  fetchPressure,
  fetchRegionalSummary,
} from "./api/client";
import { CityCard } from "./components/CityCard";
import { CityDetailPanel } from "./components/CityDetailPanel";
import { Footer } from "./components/Footer";
import { HeaderBar } from "./components/HeaderBar";
import { MethodologyMcpTab } from "./components/MethodologyMcpTab";
import { PressureView } from "./components/PressureView";
import { PrivacyPolicyPage } from "./components/PrivacyPolicyPage";
import { RegionMap } from "./components/RegionMap";
import { WhyItMatters } from "./components/WhyItMatters";
import { WHY_IT_MATTERS } from "../../schemas/why-it-matters";
import { type ActiveTab, parseRoute, syncSeoHead } from "./lib/seo";
import { tierStyle } from "./lib/tiers";

const INFODENGUE_LINKS = [
  { city: "Manaus", url: "https://info.dengue.mat.br/alerta/1302603/dengue" },
  { city: "Rio de Janeiro", url: "https://info.dengue.mat.br/alerta/3304557/dengue" },
];

const MODULE_NUMBERS: Record<string, string> = {
  sahel: "Module 1",
  "south-asia-heat": "Module 2",
  "tropical-arbovirus": "Module 3",
  "urban-smoke-basins": "Module 4",
};

export default function App() {
  // The URL is the source of truth. `monitor` is the last monitor page, so leaving the
  // methodology or privacy page returns to it.
  const [nav, setNav] = useState(() => {
    const route = parseRoute(window.location.pathname);
    return { route, monitor: route.tab === "monitor" ? route : parseRoute("/regions/sahel") };
  });
  const { route, monitor } = nav;
  const activeTab = route.tab;
  const activeRegionId = monitor.regionId;

  const showPath = (path: string) =>
    setNav((prev) => {
      const next = parseRoute(path);
      return { route: next, monitor: next.tab === "monitor" ? next : prev.monitor };
    });
  const navigate = (path: string) => {
    if (path !== window.location.pathname) window.history.pushState(null, "", path);
    showPath(path);
    // Start a new page at the top; picking another city in the same region keeps the scroll position
    const next = parseRoute(path);
    if (next.tab !== activeTab || next.regionId !== activeRegionId) window.scrollTo(0, 0);
  };
  const selectTab = (tab: ActiveTab) =>
    navigate(
      { pressure: "/", methodology: "/methodology", privacy: "/privacy-policy", monitor: monitor.path }[tab]
    );
  const selectCity = (slug: string) => navigate(`/regions/${activeRegionId}/${slug}`);

  useEffect(() => {
    const onPopState = () => showPath(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const [manifest, setManifest] = useState<ManifestPayload | null>(null);
  const [pressure, setPressure] = useState<PressurePayload | null>(null);
  const [pressureFailed, setPressureFailed] = useState(false);
  const [loadedSummary, setSummary] = useState<RegionalSummaryPayload | null>(null);
  const [series, setSeries] = useState<CitySeriesPayload | null>(null);

  const [dataSource, setDataSource] = useState<"worker_api" | "local_fallback">("worker_api");
  const [loading, setLoading] = useState(true);
  const [loadingSeries, setLoadingSeries] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchManifest()
      .then((res) => {
        setManifest(res.data);
        setDataSource(res.source);
      })
      .catch(() => {}); // The header shows "Status Unknown"
    fetchPressure()
      .then((res) => setPressure(res.data))
      .catch(() => setPressureFailed(true));
  }, []);

  const onMonitor = activeTab === "monitor";

  // Load the regional summary only when a region page is open
  useEffect(() => {
    if (!onMonitor) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchRegionalSummary(activeRegionId)
      .then((summaryRes) => {
        if (cancelled) return;
        setSummary(summaryRes.data);
        setDataSource(summaryRes.source);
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
  }, [onMonitor, activeRegionId]);

  // Never show one region's data under another region's URL
  const summary = loadedSummary?.region_id === activeRegionId ? loadedSummary : null;
  const cityFromUrl = summary?.cities.find((c) => c.slug === monitor.citySlug) ?? null;
  const selectedCity = cityFromUrl ?? summary?.cities[0] ?? null;
  const selectedCitySlug = summary ? (selectedCity?.slug ?? "") : (monitor.citySlug ?? "");

  // Load 90-day time series for selected city
  useEffect(() => {
    if (!onMonitor || !selectedCitySlug) return;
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
  }, [onMonitor, activeRegionId, selectedCitySlug]);

  useEffect(() => syncSeoHead(route, pressure), [route, pressure]);

  const overviewTier = summary ? tierStyle(summary.regional_overview.dominant_tier, summary.region_id) : null;
  const moduleLabel = MODULE_NUMBERS[activeRegionId] ?? "Active Module";

  return (
    <div className="flex min-h-screen flex-col">
      <HeaderBar
        manifest={manifest}
        activeRegionId={onMonitor ? activeRegionId : ""}
        onSelectRegion={(id) => navigate(`/regions/${id}`)}
        activeTab={activeTab}
        onSelectTab={selectTab}
        dataSource={dataSource}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {error && onMonitor && (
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
          <PrivacyPolicyPage onBackToMonitor={() => selectTab("pressure")} />
        ) : activeTab === "pressure" ? (
          pressure ? (
            <PressureView pressure={pressure} onNavigate={navigate} />
          ) : (
            <div className="surface-card flex h-72 items-center justify-center rounded-2xl px-6 text-center text-sm text-[var(--color-ink-muted)]">
              {pressureFailed
                ? "This week's overview couldn't be loaded. The region pages above may still work."
                : "Loading this week's pressure…"}
            </div>
          )
        ) : error && !summary ? null : loading || !summary ? (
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
                          ? `${summary.regional_overview.mean_score.toFixed(1)} (${overviewTier.label})`
                          : "No data"}
                      </span>
                    )}
                  </div>
                  {WHY_IT_MATTERS[activeRegionId] && (
                    <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-ink)]">
                      {WHY_IT_MATTERS[activeRegionId].summary}{" "}
                      <a href="#why-it-matters" className="font-semibold text-[#8f3d1e] underline underline-offset-2">
                        Evidence and sources
                      </a>
                    </p>
                  )}
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-ink-muted)]">
                    {summary.disclaimer}
                  </p>
                  {summary.region_id === MOSQUITO_REGION_ID && (
                    <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink)]">
                      {MOSQUITO_NOTE} For reported cases and alert levels in Brazil, see InfoDengue:{" "}
                      {INFODENGUE_LINKS.map(({ city, url }, i) => (
                        <span key={url}>
                          {i > 0 && ", "}
                          <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-[#8f3d1e] underline underline-offset-2"
                          >
                            {city}
                          </a>
                        </span>
                      ))}{" "}
                      (in Portuguese).
                    </p>
                  )}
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
                      {summary.region_id === MOSQUITO_REGION_ID ? "Favorable or Higher" : "High/Extreme Cities"}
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
              onSelectCity={selectCity}
            />

            {/* Overview Grid: 5 Regional City Cards */}
            <section aria-label={`${summary.region_name} city overview cards`}>
              <div className="mb-3 flex items-baseline justify-between">
                <h2 className="font-serif text-lg font-bold text-[var(--color-ink)]">
                  Monitoring Cities (Ranked by Current Atmospheric Stress)
                </h2>
                <span className="font-mono text-xs text-[var(--color-ink-muted)]">
                  Select a city to update the charts below
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
                {summary.cities.map((city) => (
                  <CityCard
                    key={city.slug}
                    city={city}
                    regionId={summary.region_id}
                    indexModule={summary.index_module}
                    selected={city.slug === selectedCity?.slug}
                    onSelect={() => selectCity(city.slug)}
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
                shareText={
                  pressure?.regions
                    .find((r) => r.region_id === activeRegionId)
                    ?.cities.find((c) => c.slug === selectedCity.slug)?.text
                }
                usingFallback={dataSource === "local_fallback"}
              />
            )}

            {WHY_IT_MATTERS[activeRegionId] && <WhyItMatters content={WHY_IT_MATTERS[activeRegionId]} />}
          </div>
        )}
      </main>

      <Footer manifest={manifest} onOpenPrivacy={() => selectTab("privacy")} />
    </div>
  );
}
