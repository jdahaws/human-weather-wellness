import { AlertTriangle } from "lucide-react";
import type { MouseEvent } from "react";
import type { ManifestPayload } from "../../../schemas/types";

interface FooterProps {
  manifest: ManifestPayload | null;
  onOpenPrivacy: () => void;
}

export function Footer({ manifest, onOpenPrivacy }: FooterProps) {
  const handlePrivacyClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onOpenPrivacy();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <footer className="mt-12 border-t border-[var(--color-border)] bg-[#f2ede3]/75 py-8 text-xs text-[var(--color-ink-muted)]">
      <div className="mx-auto max-w-7xl space-y-5 px-4 sm:px-6 lg:px-8">
        {/* Disclaimer */}
        <div className="rounded-xl border border-[var(--color-border)] bg-[#faf7f1]/90 p-3.5 text-[11px] leading-relaxed text-[var(--color-ink-muted)]">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9a5708]" />
            <p>
              <strong className="text-[var(--color-ink)]">Disclaimer:</strong> This site is for
              general information, research and public awareness. Its scores estimate outdoor
              weather and air conditions across a city, using computer models and forecasts that can
              be wrong or out of date. They do <strong>not</strong> measure illness, conditions on
              your street or indoors, or your personal risk, and a low score does not mean
              conditions are safe for everyone. This is not medical advice or an official warning
              service. For health or safety decisions, follow your national weather service, local
              health authorities and a qualified health professional. Data and scores are provided
              &ldquo;as is&rdquo;, without any warranty.
            </p>
          </div>
        </div>

        {/* Attribution & Links Row */}
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <div className="font-semibold text-[var(--color-ink)]">
              Human Weather Wellness Monitor · Strictly Non-Commercial Open-Source Project
            </div>
            <p>
              {manifest?.attribution.open_meteo ??
                "Weather & air quality data by Open-Meteo.com (CC BY 4.0 — strictly non-commercial)."}
            </p>
            <p className="text-[11px]">
              Contains modified Copernicus Atmosphere Monitoring Service and Copernicus Climate
              Change Service information. Neither the European Commission nor ECMWF is responsible
              for any use of it.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-4 font-medium">
            <a
              id="footer-privacy-policy-link"
              href="/privacy-policy"
              onClick={handlePrivacyClick}
              className="font-semibold text-[var(--color-ink)] underline-offset-2 hover:text-[#8f3d1e] hover:underline"
            >
              Privacy Policy
            </a>
            <a
              id="footer-feedback-link"
              href="https://github.com/jdahaws/human-weather-wellness/issues/new"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[var(--color-ink)] underline-offset-2 hover:text-[#8f3d1e] hover:underline"
            >
              Questions, corrections or ideas
            </a>
            <a
              href="https://github.com/jdahaws/human-weather-wellness"
              target="_blank"
              rel="noreferrer"
              className="text-[#8f3d1e] underline-offset-2 hover:underline"
            >
              Source code
            </a>
            <a
              href="https://open-meteo.com/en/terms"
              target="_blank"
              rel="noreferrer"
              className="text-[#8f3d1e] underline-offset-2 hover:underline"
            >
              Open-Meteo (CC BY 4.0)
            </a>
            <a
              href="/api/v1/manifest"
              target="_blank"
              rel="noreferrer"
              className="font-mono text-[var(--color-ink)] underline-offset-2 hover:underline"
            >
              /api/v1/manifest
            </a>
            <a
              href="/mcp"
              target="_blank"
              rel="noreferrer"
              className="font-mono text-[var(--color-ink)] underline-offset-2 hover:underline"
            >
              /mcp
            </a>
            <a
              href="/llms.txt"
              target="_blank"
              rel="noreferrer"
              className="font-mono text-[var(--color-ink)] underline-offset-2 hover:underline"
            >
              /llms.txt
            </a>
            <a
              href="/sitemap.xml"
              target="_blank"
              rel="noreferrer"
              className="font-mono text-[var(--color-ink)] underline-offset-2 hover:underline"
            >
              /sitemap.xml
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
