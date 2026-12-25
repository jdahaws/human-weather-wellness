import { ArrowLeft, Cookie, Globe, Lock, ShieldCheck } from "lucide-react";

interface PrivacyPolicyPageProps {
  onBackToMonitor: () => void;
}

export function PrivacyPolicyPage({ onBackToMonitor }: PrivacyPolicyPageProps) {
  return (
    <article className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <button
          id="privacy-back-btn"
          type="button"
          onClick={onBackToMonitor}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] transition-colors hover:border-[var(--color-border-strong)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Regional Monitor
        </button>
        <span className="font-mono text-xs text-[var(--color-ink-muted)]">
          Effective Date: December 25, 2026
        </span>
      </div>

      {/* Header Card */}
      <section className="surface-card rounded-2xl p-6 sm:p-8">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#8f3d1e]">
          <ShieldCheck className="h-4 w-4" />
          Privacy &amp; Data Handling
        </div>
        <h2 className="mt-1 font-serif text-3xl font-bold text-[var(--color-ink)]">
          Privacy Policy
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-[var(--color-ink-muted)]">
          <strong>Human Weather Wellness Monitor</strong> is a strictly non-commercial, open-source
          public-interest project. We do not run advertisements, sell or share user data, require
          user accounts, or embed third-party behavioral analytics or tracking pixels.
        </p>

        {/* Plain-English Highlights */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[#bddfd3] bg-[#e7f5f0] p-3.5">
            <div className="text-xs font-bold text-[#176450]">Zero Ad or Analytics Tracking</div>
            <p className="mt-1 text-xs text-[#1d5444]">
              No Google Analytics, no ad networks, no cross-site cookies, and no behavioral profiling.
            </p>
          </div>
          <div className="rounded-xl border border-[var(--color-border)] bg-[#fbf9f5] p-3.5">
            <div className="text-xs font-bold text-[var(--color-ink)]">No User Accounts</div>
            <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
              All dashboards, REST endpoints, CSV archives, and Remote MCP tools are open and unauthenticated.
            </p>
          </div>
          <div className="rounded-xl border border-[var(--color-border)] bg-[#fbf9f5] p-3.5">
            <div className="text-xs font-bold text-[var(--color-ink)]">Minimal Edge Processing</div>
            <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
              Only strictly necessary network and security metadata is handled by Cloudflare to deliver pages safely.
            </p>
          </div>
        </div>
      </section>

      {/* Cookies & Browser Storage Disclosure */}
      <section className="surface-card rounded-2xl p-6 sm:p-8">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#8f3d1e]">
          <Cookie className="h-4 w-4" />
          Cookies &amp; Site State
        </div>
        <h3 className="mt-1 font-serif text-xl font-bold text-[var(--color-ink)]">
          What Cookies or Browser Storage Are Used?
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink-muted)]">
          We keep browser state minimal and transparent. Below is an exact accounting of what this
          site and its hosting layer may store in your browser:
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--color-border)] text-[var(--color-ink-muted)]">
                <th className="py-2 pr-3 font-semibold">Category</th>
                <th className="py-2 px-3 font-semibold">Status</th>
                <th className="py-2 pl-3 font-semibold">Purpose &amp; Retention</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]/70">
              <tr>
                <td className="py-3 pr-3 font-semibold text-[var(--color-ink)]">
                  Application Site State
                </td>
                <td className="py-3 px-3 font-mono text-[#176450]">URL &amp; Memory Only</td>
                <td className="py-3 pl-3 text-[var(--color-ink-muted)]">
                  Your active region, selected city, and chart window are held in page memory and
                  reflected in the URL path (for example,{" "}
                  <code className="font-mono text-[var(--color-ink)]">/regions/sahel/niamey</code>).
                  The application itself currently sets <strong>no first-party cookies</strong> and
                  writes <strong>no data to localStorage or sessionStorage</strong>.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-3 font-semibold text-[var(--color-ink)]">
                  Strictly Necessary Security Cookies (Cloudflare)
                </td>
                <td className="py-3 px-3 font-mono text-[#925506]">Conditional / Essential</td>
                <td className="py-3 pl-3 text-[var(--color-ink-muted)]">
                  Our site is hosted on Cloudflare. If automated abuse protection or a WAF rate-limit
                  challenge is triggered, Cloudflare may set strictly necessary security cookies
                  (such as <code className="font-mono text-[var(--color-ink)]">__cf_bm</code> or{" "}
                  <code className="font-mono text-[var(--color-ink)]">cf_clearance</code>) solely to
                  distinguish human traffic from bots and keep the service free. These cookies are
                  never used for advertising or cross-site tracking.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-3 font-semibold text-[var(--color-ink)]">
                  Analytics, Marketing &amp; Advertising Cookies
                </td>
                <td className="py-3 px-3 font-mono text-[#176450]">None</td>
                <td className="py-3 pl-3 text-[var(--color-ink-muted)]">
                  We do not use analytics cookies, advertising identifiers, fingerprinting scripts, or
                  third-party social trackers.
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p className="mt-4 rounded-xl bg-[var(--color-surface-muted)]/70 p-3.5 text-xs leading-relaxed text-[var(--color-ink-muted)]">
          <strong className="text-[var(--color-ink)]">Future Site-State Preferences:</strong> If we
          later add optional user preferences (such as remembering your default region or color
          theme via functional cookies or browser <code className="font-mono">localStorage</code>),
          those strictly functional entries will be documented in the table above prior to release.
        </p>
      </section>

      {/* Network Requests, API & Third-Party Assets */}
      <section className="surface-card rounded-2xl p-6 sm:p-8">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#8f3d1e]">
          <Globe className="h-4 w-4" />
          Infrastructure, API &amp; Third Parties
        </div>
        <h3 className="mt-1 font-serif text-xl font-bold text-[var(--color-ink)]">
          Technical Request Data &amp; External Resources
        </h3>
        <div className="mt-3 space-y-3 text-sm leading-relaxed text-[var(--color-ink-muted)]">
          <p>
            <strong className="text-[var(--color-ink)]">1. Cloudflare Edge Delivery:</strong> When
            you view the website, call our REST API (<code className="font-mono text-xs">/api/v1/*</code>),
            or connect an AI client to our Remote MCP server (<code className="font-mono text-xs">/mcp</code>),
            Cloudflare processes standard HTTP metadata (IP address, request path, timestamp, and
            user-agent) transiently at the network edge to serve encrypted HTTPS responses, enforce
            rate limits, and mitigate DDoS attacks. We do not log or persist personal data or MCP
            query histories in our Cloudflare R2 data bucket.
          </p>
          <p>
            <strong className="text-[var(--color-ink)]">2. Fonts:</strong> Fonts are served from
            this site, so your browser does not contact Google or any other font provider.
          </p>
          <p>
            <strong className="text-[var(--color-ink)]">3. Upstream Weather Sources:</strong> Your
            browser never connects directly to Open-Meteo or Copernicus. All upstream
            weather and air quality fetches run offline on our maintainer&apos;s daily ETL
            pipeline and are published as pre-aggregated static JSON/CSV files.
          </p>
          <p>
            <strong className="text-[var(--color-ink)]">4. AI Browser Support:</strong> Cloudflare
            may add a small script (<code className="font-mono text-xs">/.webmcp/bridge.js</code>)
            that lets AI-enabled browsers use this site&apos;s MCP tools. It sets no cookies and
            stores nothing in your browser. If a tool is used through it, the script reports the
            tool&apos;s name, whether it worked and how long it took.
          </p>
          <p>
            <strong className="text-[var(--color-ink)]">5. External Links:</strong> Clicking links to
            external attribution or licensing sites (such as Open-Meteo or Copernicus) takes you to
            third-party websites governed by their own privacy policies.
          </p>
        </div>
      </section>

      {/* Changes & Contact */}
      <section className="surface-card rounded-2xl p-6 sm:p-8">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#8f3d1e]">
          <Lock className="h-4 w-4" />
          Transparency &amp; Updates
        </div>
        <h3 className="mt-1 font-serif text-xl font-bold text-[var(--color-ink)]">
          Children&apos;s Privacy, Policy Updates &amp; Contact
        </h3>
        <div className="mt-3 space-y-3 text-sm leading-relaxed text-[var(--color-ink-muted)]">
          <p>
            Because we do not collect personal information, accounts, or user submissions, we do not
            knowingly collect data from children or any individual visitor.
          </p>
          <p>
            If we ever introduce privacy-preserving aggregated traffic metrics or optional functional
            cookies in a future version, we will update this page and its effective date accordingly.
            As an open-source project, all client and server source code governing data handling is
            publicly inspectable in the{" "}
            <a href="https://github.com/jdahaws/human-weather-wellness" target="_blank" rel="noreferrer" className="text-[#8f3d1e] underline">
              project repository
            </a>
            .
          </p>
          <p>
            For questions or corrections,{" "}
            <a href="https://github.com/jdahaws/human-weather-wellness/issues/new" target="_blank" rel="noreferrer" className="text-[#8f3d1e] underline">
              open an issue on GitHub
            </a>
            . Issues are public and need a GitHub account, so please leave out personal or health
            information.
          </p>
        </div>
      </section>
    </article>
  );
}
