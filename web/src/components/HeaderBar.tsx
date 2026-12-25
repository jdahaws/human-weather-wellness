import { Activity, BookOpen, CalendarDays, CheckCircle2, Clock, Globe2, ServerCrash, Wind } from "lucide-react";
import { useState } from "react";
import type { ManifestPayload, RegionCatalogEntry } from "../../../schemas/types";
import type { ActiveTab } from "../lib/seo";
import { computeFreshness, formatUtcTimestamp } from "../lib/tiers";

interface HeaderBarProps {
  manifest: ManifestPayload | null;
  activeRegionId: string;
  onSelectRegion: (regionId: string) => void;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  dataSource: "worker_api" | "local_fallback";
}

export function HeaderBar({
  manifest,
  activeRegionId,
  onSelectRegion,
  activeTab,
  onSelectTab,
  dataSource,
}: HeaderBarProps) {
  const [showFeedPopover, setShowFeedPopover] = useState(false);

  const freshness = computeFreshness(
    manifest?.last_updated_utc,
    manifest?.freshness_thresholds_hours
  );
  const regions: RegionCatalogEntry[] = manifest?.regions ?? [];

  return (
    <header className="relative z-30 border-b sm:sticky sm:top-0 border-[var(--color-border)] bg-[#f8f5ef]/95 backdrop-blur-sm">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Top Masthead Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 py-4">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#d6c9b8] bg-[#f4eadc] text-[#8f3d1e]"
              aria-hidden="true"
            >
              <Wind className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="font-serif text-xl font-bold tracking-tight text-[var(--color-ink)] sm:text-2xl">
                  Human Weather Wellness Monitor
                </h1>
                <span className="hidden rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--color-ink-muted)] sm:inline-block">
                  NON-COMMERCIAL · CC BY 4.0
                </span>
              </div>
              <p className="text-xs text-[var(--color-ink-muted)] sm:text-sm">
                The heat, smoke, dry air and mosquito weather people are living with
              </p>
            </div>
          </div>

          {/* Right: View Switcher + Live Data Freshness Badge */}
          <div className="flex flex-wrap items-center gap-2.5">
            <nav
              aria-label="Primary view"
              className="inline-flex rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-0.5"
            >
              <button
                id="nav-tab-pressure"
                type="button"
                onClick={() => onSelectTab("pressure")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === "pressure"
                    ? "bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs"
                    : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                This week
              </button>
              <button
                id="nav-tab-monitor"
                type="button"
                onClick={() => onSelectTab("monitor")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === "monitor"
                    ? "bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs"
                    : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                Regions
              </button>
              <button
                id="nav-tab-methodology"
                type="button"
                onClick={() => onSelectTab("methodology")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === "methodology"
                    ? "bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs"
                    : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                Methodology &amp; MCP
              </button>
            </nav>

            <div className="relative">
              <button
                id="freshness-badge-btn"
                type="button"
                onClick={() => setShowFeedPopover((prev) => !prev)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90 ${freshness.classes}`}
                title="Inspect ETL feed freshness and source status"
              >
                {freshness.state === "fresh" ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : freshness.state === "outdated" ? (
                  <ServerCrash className="h-3.5 w-3.5" />
                ) : (
                  <Clock className="h-3.5 w-3.5" />
                )}
                <span>{freshness.label}</span>
                {manifest?.run_mode === "mock" && (
                  <span className="rounded bg-black/10 px-1.5 py-0.5 font-mono text-[10px] uppercase">
                    Mock
                  </span>
                )}
              </button>

              {showFeedPopover && manifest && (
                <div className="surface-card absolute right-0 mt-2 w-80 rounded-xl p-4 text-left shadow-lg">
                  <div className="mb-2 flex items-center justify-between border-b border-[var(--color-border)] pb-2">
                    <span className="text-xs font-semibold text-[var(--color-ink)]">
                      Pipeline Freshness &amp; Feeds
                    </span>
                    <span className="font-mono text-[11px] text-[var(--color-ink-muted)]">
                      v{manifest.schema_version}
                    </span>
                  </div>
                  <div className="mb-3 space-y-1 text-xs text-[var(--color-ink-muted)]">
                    <div className="flex justify-between">
                      <span>Last Updated:</span>
                      <span className="font-mono text-[var(--color-ink)]">
                        {formatUtcTimestamp(manifest.last_updated_utc)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Data Transport:</span>
                      <span className="font-mono text-[var(--color-ink)]">
                        {dataSource === "worker_api" ? "Worker API (R2)" : "Dev Local Fallback"}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {Object.entries(manifest.feed_status).map(([feedKey, entry]) => (
                      <div
                        key={feedKey}
                        className="flex items-start justify-between gap-2 rounded-lg bg-[var(--color-surface-muted)] px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-medium text-[var(--color-ink)]">
                            {feedKey}
                          </div>
                          {entry.detail && (
                            <div className="truncate text-[var(--color-ink-muted)]">
                              {entry.detail}
                            </div>
                          )}
                        </div>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            entry.status === "ok"
                              ? "bg-[#e7f5f0] text-[#176450]"
                              : entry.status === "mock"
                                ? "bg-[#e8eff7] text-[#1e4d7b]"
                                : entry.status === "disabled"
                                  ? "bg-[#ebe7de] text-[#59616c]"
                                  : "bg-[#fef4e4] text-[#925506]"
                          }`}
                        >
                          {entry.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Region Selector Strip */}
        <div className="flex items-center gap-2 overflow-x-auto border-t border-[var(--color-border)]/70 py-2.5">
          <span className="inline-flex shrink-0 items-center gap-1.5 pr-1 text-xs font-semibold uppercase tracking-wider text-[var(--color-ink-muted)]">
            <Globe2 className="h-3.5 w-3.5" />
            Regions
          </span>
          {regions.map((region) => {
            const isSelected = region.id === activeRegionId && region.status === "active";
            const isPlanned = region.status === "planned";
            return (
              <button
                key={region.id}
                id={`region-pill-${region.id}`}
                type="button"
                disabled={isPlanned}
                onClick={() => onSelectRegion(region.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  isSelected
                    ? "border-[#8f3d1e] bg-[#8f3d1e] text-white"
                    : isPlanned
                      ? "cursor-not-allowed border-dashed border-[var(--color-border)] bg-transparent text-[var(--color-ink-muted)]/75"
                      : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-ink)] hover:border-[var(--color-border-strong)]"
                }`}
              >
                <span>{region.short_name}</span>
                {isPlanned ? (
                  <span className="rounded-full bg-[var(--color-surface-muted)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">
                    Planned
                  </span>
                ) : (
                  <span className="font-mono text-[10px] opacity-85">
                    {region.cities.length} cities
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}
