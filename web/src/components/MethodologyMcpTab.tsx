import { tierLabel } from "../../../schemas/tier-labels";
import type { RiskTier } from "../../../schemas/types";
import { AlertTriangle, Check, Copy, Cpu, ExternalLink, Scale, Search, Terminal } from "lucide-react";
import { useState } from "react";
import type { ManifestPayload } from "../../../schemas/types";

interface MethodologyMcpTabProps {
  manifest: ManifestPayload | null;
}

interface ModuleSpec {
  id: string;
  label: string;
  code: string;
  title: string;
  summary: string;
  coverageNote: string;
  rows: Array<{ component: string; full: string; metOnly: string; trigger: string }>;
}

const MODULE_SPECS: ModuleSpec[] = [
  {
    id: "sahel",
    label: "Sahel Harmattan",
    code: "harmattan_v1",
    title: "Harmattan Health Risk Index (0–100)",
    summary:
      "Tracks dry N/NE Harmattan wind regimes, sharp relative humidity drops, diurnal cooling swings, and Saharan/Bodélé mineral dust loading across the West African Meningitis Belt.",
    coverageNote:
      "CAMS dust/PM forecasts cover about 4 full days; later forecast days switch to weather-only (met_only) scoring, so their scores are not directly comparable.",
    rows: [
      { component: "Mineral Dust & PM", full: "35%", metOnly: "— (N/A)", trigger: "CAMS PM10 (>150 / 300 µg/m³), Dust (>200 µg/m³), PM2.5 (>55 µg/m³)" },
      { component: "Aridity / RH Drop", full: "30%", metOnly: "46%", trigger: "2m Min & Mean RH with sharp inflection below 20% and 10%" },
      { component: "NE Wind Persistence", full: "20%", metOnly: "31%", trigger: "10m wind from 345°–075° × speed × 3–7 day streak multiplier" },
      { component: "Diurnal Temp Swing", full: "15%", metOnly: "23%", trigger: "Daily Tmax − Tmin amplitude (severe >16°C)" },
    ],
  },
  {
    id: "south-asia-heat",
    label: "South Asia Heat",
    code: "wet_bulb_v1",
    title: "Humid Heat Stress Index (0–100)",
    summary:
      "Quantifies outdoor physiological humid-heat stress across the Indo-Gangetic Plain and Bengal Delta using hourly Stull (2011) wet-bulb temperature, tropical-night recovery deficits, and multi-day heatwave persistence.",
    coverageNote:
      "All four inputs are meteorological (2m T, 2m RH, UV), so all 14 forecast days carry full coverage.",
    rows: [
      { component: "Peak Wet-Bulb (Tw)", full: "40%", metOnly: "40%", trigger: "Daily max Stull Tw (high ≥27.5°C, severe ≥29.5°C, extreme ≥31.5°C)" },
      { component: "Overnight Recovery", full: "25%", metOnly: "25%", trigger: "Daily Tmin limiting nocturnal cooling (>24.5°C / 27°C / 30°C)" },
      { component: "Heat Persistence", full: "20%", metOnly: "20%", trigger: "Consecutive days with Tw ≥ 26.5°C or Tmax ≥ 39°C (3–7d multiplier)" },
      { component: "Thermal / UV Load", full: "15%", metOnly: "15%", trigger: "Daytime Tmax (36–48°C) combined with peak UV index" },
    ],
  },
  {
    id: "tropical-arbovirus",
    label: "Arbovirus Windows",
    code: "arbovirus_v1",
    title: "Vector Climate Suitability Index (0–100)",
    summary:
      "Evaluates meteorological climate suitability windows for Aedes mosquitoes based on the unimodal Mordecai et al. (2017) thermal curve, 14-day lagged rainfall breeding pools, and ambient humidity.",
    coverageNote:
      "All four inputs are meteorological (2m T, 2m RH, hourly precipitation), giving full 14-day forecast coverage.",
    rows: [
      { component: "Aedes Thermal Curve", full: "35%", metOnly: "35%", trigger: "Unimodal curve peaking at 28.5°C mean T (optimal 25–32°C; drops <18°C & >35°C)" },
      { component: "14d Lagged Rainfall", full: "30%", metOnly: "30%", trigger: "14-day cumulative rainfall (optimal 40–190 mm; penalizes drought & washout >350 mm)" },
      { component: "Vector Humidity", full: "20%", metOnly: "20%", trigger: "Daily mean RH supporting adult mosquito survival (>74%–85%)" },
      { component: "Window Persistence", full: "15%", metOnly: "15%", trigger: "Consecutive warm-humid days sustaining extrinsic incubation" },
    ],
  },
  {
    id: "urban-smoke-basins",
    label: "Smoke Basins",
    code: "smoke_basin_v1",
    title: "Basin Smoke Exposure Index (0–100)",
    summary:
      "Tracks fine particulate smoke loading (CAMS PM2.5 and carbon monoxide biomass tracers) coupled with valley wind stagnation, clear-sky radiative inversion traps, and dry washout deficits.",
    coverageNote:
      "CAMS PM2.5/CO forecasts cover about 4 full days; later forecast days switch to weather-only (met_only) stagnation and inversion weights, so their scores are not directly comparable.",
    rows: [
      { component: "Fine PM2.5 & CO Smoke", full: "45%", metOnly: "— (N/A)", trigger: "CAMS PM2.5 (high >55, extreme >120 µg/m³) + CO biomass burning tracer" },
      { component: "Valley Air Stagnation", full: "25%", metOnly: "46%", trigger: "Weak 10m wind speed (≤8 km/h) × multi-day calm stagnation streak" },
      { component: "Inversion Trap", full: "15%", metOnly: "27%", trigger: "Clear-sky diurnal cooling swing amplified under calm winds" },
      { component: "Dry Washout Deficit", full: "15%", metOnly: "27%", trigger: "Consecutive dry days (<2 mm rain) without wet deposition scouring" },
    ],
  },
];

export function MethodologyMcpTab({ manifest }: MethodologyMcpTabProps) {
  const [selectedSpecId, setSelectedSpecId] = useState<string>("sahel");
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);

  const spec = MODULE_SPECS.find((s) => s.id === selectedSpecId) ?? MODULE_SPECS[0];
  const origin = typeof window !== "undefined" ? window.location.origin : "https://your-domain.org";
  const mcpUrl = `${origin}/mcp`;

  const clientConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        "human-weather-wellness": {
          url: mcpUrl,
          transport: "streamable-http",
        },
      },
    },
    null,
    2
  );

  const copyText = async (text: string, which: "url" | "config") => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === "url") {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 1800);
      } else {
        setCopiedConfig(true);
        setTimeout(() => setCopiedConfig(false), 1800);
      }
    } catch {
      // ignore clipboard restriction
    }
  };

  return (
    <div className="space-y-6">
      {/* Non-Clinical Exposure Disclaimer */}
      <section className="rounded-2xl border border-[#e7c49a] bg-[#fef7ec] p-5">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#9a5708]" />
          <div>
            <h2 className="font-serif text-lg font-bold text-[#5e3404]">
              Atmospheric Exposure Monitor — Not Clinical Surveillance
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#6b3f0b]">
              All four regional indices quantify outdoor <strong>atmospheric exposure conditions</strong>{" "}
              (Harmattan dust &amp; aridity, Stull wet-bulb heat stress, Aedes thermal-rainfall suitability windows, and basin PM2.5/CO smoke inversions). They do{" "}
              <strong>not</strong> report or forecast clinical case counts, hospital admissions, mosquito trapping counts, or medical diagnoses.
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Transparent Index Methodology across all 4 modules */}
        <section className="surface-card rounded-2xl p-5 sm:p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#8f3d1e]">
              <Scale className="h-4 w-4" />
              Index Formula · {spec.code}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MODULE_SPECS.map((m) => (
                <button
                  key={m.id}
                  id={`formula-tab-${m.id}`}
                  type="button"
                  onClick={() => setSelectedSpecId(m.id)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    m.id === spec.id
                      ? "border-[#8f3d1e] bg-[#8f3d1e] text-white"
                      : "border-[var(--color-border)] bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <h2 className="mt-3 font-serif text-2xl font-bold text-[var(--color-ink)]">
            {spec.title}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink-muted)]">
            {spec.summary}
          </p>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-[var(--color-ink-muted)]">
                  <th className="py-2 pr-3 font-semibold">Component</th>
                  <th className="py-2 px-3 font-semibold">Full Weight</th>
                  <th className="py-2 px-3 font-semibold">Weather-Only Weight</th>
                  <th className="py-2 pl-3 font-semibold">Key Physical Triggers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]/70">
                {spec.rows.map((row) => (
                  <tr key={row.component}>
                    <td className="py-2.5 pr-3 font-semibold text-[var(--color-ink)]">{row.component}</td>
                    <td className="py-2.5 px-3 font-mono">{row.full}</td>
                    <td className="py-2.5 px-3 font-mono text-[var(--color-ink-muted)]">{row.metOnly}</td>
                    <td className="py-2.5 pl-3 text-[var(--color-ink-muted)]">{row.trigger}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[
              { tier: "Low", range: "0–24", bg: "bg-[#e7f5f0] text-[#176450] border-[#bddfd3]" },
              { tier: "Moderate", range: "25–49", bg: "bg-[#fef4e4] text-[#925506] border-[#eed3a5]" },
              { tier: "High", range: "50–74", bg: "bg-[#fdefe6] text-[#a93c0f] border-[#efc7b2]" },
              { tier: "Extreme", range: "75–100", bg: "bg-[#fce9ea] text-[#8e1a20] border-[#eab9bc]" },
            ].map((t) => (
              <div key={t.tier} className={`rounded-lg border px-3 py-2 text-center ${t.bg}`}>
                <div className="text-xs font-bold">{tierLabel(spec.id, t.tier as RiskTier)}</div>
                <div className="font-mono text-xs">{t.range}</div>
              </div>
            ))}
          </div>

          <div className="mt-5 rounded-xl bg-[var(--color-surface-muted)]/70 p-3.5 text-xs leading-relaxed text-[var(--color-ink-muted)]">
            <strong className="text-[var(--color-ink)]">Forecast Horizon Transparency:</strong>{" "}
            {spec.coverageNote}
          </div>
        </section>

        {/* Right: Remote MCP + GEO Discovery Panel */}
        <section className="surface-card rounded-2xl p-5 sm:p-6 lg:col-span-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#8f3d1e]">
            <Cpu className="h-4 w-4" />
            Authless Streamable HTTP MCP &amp; GEO
          </div>
          <h2 className="mt-1 font-serif text-2xl font-bold text-[var(--color-ink)]">
            Connect AI Clients &amp; Search
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink-muted)]">
            Query live exposure tiers across all 4 belts and 20 cities directly from Claude, Cursor, Antigravity, or any Streamable HTTP MCP client — zero API keys required.
          </p>

          <div className="mt-4">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-ink-muted)]">
              Remote MCP Endpoint URL
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              <code
                id="mcp-endpoint-url"
                className="flex-1 overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[#faf7f1] px-3 py-2 font-mono text-xs text-[var(--color-ink)]"
              >
                {mcpUrl}
              </code>
              <button
                id="copy-mcp-url-btn"
                type="button"
                onClick={() => copyText(mcpUrl, "url")}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#1b2026] px-3 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90"
              >
                {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedUrl ? "Copied" : "Copy"}
              </button>
            </div>
          </div>

          <div className="mt-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-ink-muted)]">
              Exposed MCP Tools
            </div>
            <ul className="mt-2 space-y-1.5 text-xs">
              {[
                { name: "get_pressure_overview()", desc: "All 20 cities in one call: scores, plain-language summary, temperature and humidity compared to normal" },
                { name: "get_why_it_matters(region)", desc: "How the weather affects health, such as dry, dusty air and meningitis, with sources" },
                { name: "get_compared_to_normal(region, city)", desc: "Temperature and humidity against the 1991–2020 average for the time of year" },
                { name: "list_regions()", desc: "Discover all 4 active belts and 20 city slugs" },
                { name: "get_data_freshness()", desc: "Returns manifest, feed health, and CC BY 4.0 metadata" },
                { name: "get_regional_health_summary(region)", desc: "Current scores, tiers, drivers, and 14d outlook" },
                { name: "get_city_exposure_series(region, city, days)", desc: "Recent + forecast daily timeline (7–90 days)" },
              ].map((tool) => (
                <li
                  key={tool.name}
                  className="rounded-lg border border-[var(--color-border)]/80 bg-[#fbf9f5] px-3 py-2"
                >
                  <div className="font-mono font-semibold text-[var(--color-ink)]">{tool.name}</div>
                  <div className="mt-0.5 text-[var(--color-ink-muted)]">{tool.desc}</div>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-ink-muted)]">
                <Terminal className="h-3.5 w-3.5" />
                MCP Client JSON Snippet
              </span>
              <button
                type="button"
                onClick={() => copyText(clientConfigSnippet, "config")}
                className="text-xs font-semibold text-[#8f3d1e] hover:underline"
              >
                {copiedConfig ? "Copied!" : "Copy JSON"}
              </button>
            </div>
            <pre className="mt-1.5 overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[#1b2026] p-3 font-mono text-[11px] leading-relaxed text-[#f3efe6]">
              {clientConfigSnippet}
            </pre>
          </div>

          {/* GEO / SEO Machine-Readable Discovery Links */}
          <div className="mt-4 rounded-xl border border-[var(--color-border)] bg-[#fbf9f5] p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-ink-muted)]">
              <Search className="h-3.5 w-3.5 text-[#8f3d1e]" />
              Search &amp; AI Crawler Discovery (SEO / GEO)
            </div>
            <div className="mt-2 flex flex-wrap gap-2 font-mono text-[11px]">
              {[
                { href: "/llms.txt", label: "/llms.txt" },
                { href: "/llms-full.txt", label: "/llms-full.txt" },
                { href: "/sitemap.xml", label: "/sitemap.xml" },
                { href: "/.well-known/mcp.json", label: "/.well-known/mcp.json" },
              ].map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1 text-[var(--color-ink)] hover:border-[#8f3d1e] hover:text-[#8f3d1e]"
                >
                  {link.label}
                </a>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Data Attribution & Licensing */}
      <section className="surface-card rounded-2xl p-5 sm:p-6">
        <h2 className="font-serif text-xl font-bold text-[var(--color-ink)]">
          Data Attribution &amp; Strictly Non-Commercial Licensing
        </h2>
        <p className="mt-1 text-sm text-[var(--color-ink-muted)]">
          This platform operates strictly non-commercially with zero ads, paywalls, or upsells. All API responses, CSV archives, GEO feeds, and MCP tool payloads include mandatory CC BY 4.0 and Copernicus attribution.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(manifest?.attribution.sources ?? []).map((src) => (
            <div
              key={src.name}
              className="rounded-xl border border-[var(--color-border)] bg-[#fbf9f5] p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-bold text-[var(--color-ink)]">{src.name}</div>
                <a
                  href={src.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#8f3d1e] hover:opacity-80"
                  aria-label={`Open ${src.name} license terms`}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
              <div className="mt-1 inline-block rounded bg-[var(--color-surface-muted)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--color-ink-muted)]">
                {src.license}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--color-ink-muted)]">
                {src.notice}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
