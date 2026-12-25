import type { CitySummary } from "../../../schemas/types";
import { tierStyle } from "../lib/tiers";

interface RegionMapProps {
  regionId: string;
  regionName: string;
  cities: CitySummary[];
  selectedSlug: string;
  onSelectCity: (slug: string) => void;
}

interface MapViewport {
  west: number;
  east: number;
  south: number;
  north: number;
  latLines: number[];
  lonLines: number[];
  title: string;
  subtitle: string;
  corridorLabel: string;
  corridorNote: string;
  bandStartLat: number;
  bandEndLat: number;
  bandColors: [string, string, string];
  streamlines: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  aboveSlugs: Set<string>;
}

const WIDTH = 720;
const HEIGHT = 260;

const VIEWPORTS: Record<string, MapViewport> = {
  sahel: {
    west: -12.5,
    east: 18.5,
    south: 8.0,
    north: 17.5,
    latLines: [10, 12, 14, 16],
    lonLines: [-10, -5, 0, 5, 10, 15],
    title: "Sahel Meningitis Belt — Spatial Exposure Corridor",
    subtitle: "Click any monitoring city to inspect synchronized 90-day risk, humidity, and CAMS dust/PM profiles",
    corridorLabel: "BODÉLÉ / SAHARA NE FLOW",
    corridorNote: "Humid Forest / Cocoa Belt Transition (<10°N)",
    bandStartLat: 15.2,
    bandEndLat: 10.6,
    bandColors: ["#d8b98a", "#cf8f52", "#b85a32"],
    streamlines: [
      { x1: 680, y1: 28, x2: 590, y2: 96 },
      { x1: 560, y1: 22, x2: 465, y2: 92 },
      { x1: 425, y1: 24, x2: 335, y2: 95 },
      { x1: 280, y1: 30, x2: 195, y2: 102 },
    ],
    aboveSlugs: new Set(["niamey", "ndjamena"]),
  },
  "south-asia-heat": {
    west: 64.5,
    east: 94.0,
    south: 19.5,
    north: 34.0,
    latLines: [22, 26, 30],
    lonLines: [68, 74, 80, 86, 92],
    title: "Indo-Gangetic Plain & Bengal Delta — Wet-Bulb Heat Corridor",
    subtitle: "Click any city to inspect Stull wet-bulb peak temperatures, tropical night minimums, and 14-day heatwave outlooks",
    corridorLabel: "INDO-GANGETIC HUMID-HEAT BASIN",
    corridorNote: "Bay of Bengal Moisture Advection",
    bandStartLat: 31.8,
    bandEndLat: 22.0,
    bandColors: ["#e7a158", "#d86b34", "#b42f24"],
    streamlines: [
      { x1: 620, y1: 232, x2: 525, y2: 170 },
      { x1: 510, y1: 226, x2: 405, y2: 156 },
      { x1: 205, y1: 72, x2: 295, y2: 112 },
    ],
    aboveSlugs: new Set(["lahore", "dhaka"]),
  },
  "tropical-arbovirus": {
    west: -84.0,
    east: -38.0,
    south: -26.5,
    north: 22.5,
    latLines: [-20, -10, 0, 10, 20],
    lonLines: [-80, -70, -60, -50, -40],
    title: "Tropical Americas & Caribbean — Aedes Climate Suitability Belt",
    subtitle: "Click any city to inspect thermal suitability curves (25–32°C), 14-day lagged rainfall pools, and humidity windows",
    corridorLabel: "INTERTROPICAL THERMAL-HUMIDITY BELT",
    corridorNote: "Optimal Aedes Thermal Band (25–32°C)",
    bandStartLat: 19.5,
    bandEndLat: -23.5,
    bandColors: ["#7bb89d", "#48997d", "#2c7c66"],
    streamlines: [
      { x1: 590, y1: 70, x2: 470, y2: 96 },
      { x1: 560, y1: 145, x2: 435, y2: 132 },
      { x1: 635, y1: 205, x2: 545, y2: 185 },
    ],
    aboveSlugs: new Set(["medellin", "manaus"]),
  },
  "urban-smoke-basins": {
    west: 81.5,
    east: 109.5,
    south: 14.5,
    north: 30.5,
    latLines: [18, 22, 26],
    lonLines: [85, 90, 95, 100, 105],
    title: "Himalayan–Mekong Smoke & Thermal Inversion Basins",
    subtitle: "Click any valley city to inspect CAMS PM2.5 / CO smoke plumes, calm air stagnation streaks, and nocturnal inversion traps",
    corridorLabel: "MOUNTAIN BASIN STAGNATION ZONE",
    corridorNote: "Dry-Season Biomass Smoke & Valley Inversion Trap",
    bandStartLat: 28.5,
    bandEndLat: 17.0,
    bandColors: ["#c8b38c", "#c6894b", "#9b4928"],
    streamlines: [
      { x1: 190, y1: 55, x2: 265, y2: 78 },
      { x1: 395, y1: 145, x2: 470, y2: 158 },
      { x1: 525, y1: 118, x2: 590, y2: 135 },
    ],
    aboveSlugs: new Set(["kathmandu", "chiang-rai", "hanoi"]),
  },
};

function project(vp: MapViewport, lon: number, lat: number): { x: number; y: number } {
  const x = ((lon - vp.west) / (vp.east - vp.west)) * WIDTH;
  const y = ((vp.north - lat) / (vp.north - vp.south)) * HEIGHT;
  return { x, y };
}

export function RegionMap({
  regionId,
  regionName,
  cities,
  selectedSlug,
  onSelectCity,
}: RegionMapProps) {
  const vp = VIEWPORTS[regionId] ?? VIEWPORTS.sahel;
  const bandTop = project(vp, vp.west, vp.bandStartLat).y;
  const bandBottom = project(vp, vp.west, vp.bandEndLat).y;

  return (
    <div className="surface-card overflow-hidden rounded-2xl p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-serif text-base font-bold text-[var(--color-ink)]">{vp.title}</h2>
          <p className="text-xs text-[var(--color-ink-muted)]">{vp.subtitle}</p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-[var(--color-ink-muted)]">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#1f7a63]" /> Low
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#c67b12]" /> Moderate
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#c94a16]" /> High
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#a71e25]" /> Extreme
          </span>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-[var(--color-border)] bg-[#f2ede2]">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label={`${regionName} atmospheric exposure map showing ${cities.map((c) => c.name).join(", ")}`}
        >
          <defs>
            <linearGradient id={`band-${regionId}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={vp.bandColors[0]} stopOpacity="0.22" />
              <stop offset="55%" stopColor={vp.bandColors[1]} stopOpacity="0.26" />
              <stop offset="100%" stopColor={vp.bandColors[2]} stopOpacity="0.30" />
            </linearGradient>
            <marker
              id={`arrow-${regionId}`}
              viewBox="0 0 10 10"
              refX="6"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#8f3d1e" fillOpacity="0.42" />
            </marker>
          </defs>

          <rect x="0" y="0" width={WIDTH} height={HEIGHT} fill="#f4efe4" />

          {/* Regional Risk Corridor Band */}
          <rect
            x="0"
            y={Math.min(bandTop, bandBottom)}
            width={WIDTH}
            height={Math.abs(bandBottom - bandTop)}
            fill={`url(#band-${regionId})`}
          />

          {/* Graticules */}
          {vp.latLines.map((lat) => {
            const { y } = project(vp, vp.west, lat);
            const label = lat === 0 ? "0°" : lat > 0 ? `${lat}°N` : `${Math.abs(lat)}°S`;
            return (
              <g key={`lat-${lat}`}>
                <line
                  x1="0"
                  y1={y}
                  x2={WIDTH}
                  y2={y}
                  stroke="#c9c0ae"
                  strokeWidth="0.7"
                  strokeDasharray="3 4"
                />
                <text
                  x="8"
                  y={y - 4}
                  fontSize="9.5"
                  fill="#6e737c"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {label}
                </text>
              </g>
            );
          })}
          {vp.lonLines.map((lon) => {
            const { x } = project(vp, lon, vp.south);
            const label = lon === 0 ? "0°" : lon < 0 ? `${Math.abs(lon)}°W` : `${lon}°E`;
            return (
              <g key={`lon-${lon}`}>
                <line
                  x1={x}
                  y1="0"
                  x2={x}
                  y2={HEIGHT}
                  stroke="#c9c0ae"
                  strokeWidth="0.7"
                  strokeDasharray="3 4"
                />
                <text
                  x={x + 4}
                  y={HEIGHT - 7}
                  fontSize="9.5"
                  fill="#6e737c"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {label}
                </text>
              </g>
            );
          })}

          {/* Regional Flow / Transport Streamlines */}
          {vp.streamlines.map((v, i) => (
            <path
              key={i}
              d={`M ${v.x1} ${v.y1} Q ${(v.x1 + v.x2) / 2 + 8} ${(v.y1 + v.y2) / 2 - 6} ${v.x2} ${v.y2}`}
              fill="none"
              stroke="#8f3d1e"
              strokeOpacity="0.34"
              strokeWidth="1.25"
              strokeDasharray="5 4"
              markerEnd={`url(#arrow-${regionId})`}
            />
          ))}

          {/* Geographic Context Labels */}
          <text
            x={WIDTH - 16}
            y="20"
            textAnchor="end"
            fontSize="9.5"
            fontWeight="600"
            fill="#8f3d1e"
            fillOpacity="0.78"
            letterSpacing="0.06em"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            {vp.corridorLabel}
          </text>
          <text
            x="16"
            y={HEIGHT - 22}
            fontSize="9.5"
            fill="#59616c"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            {vp.corridorNote}
          </text>

          {/* Interactive City Markers */}
          {cities.map((city) => {
            const { x, y } = project(vp, city.lon, city.lat);
            const tier = tierStyle(city.current.tier);
            const isSelected = city.slug === selectedSlug;
            const radius = isSelected ? 10 : 7.5;
            const labelAbove = vp.aboveSlugs.has(city.slug) || y > HEIGHT - 42;
            const labelY = Math.max(18, Math.min(HEIGHT - 16, labelAbove ? y - 17 : y + 23));
            const labelX = Math.max(58, Math.min(WIDTH - 58, x));
            const labelText = `${city.name} · ${city.current.risk_score !== null ? Math.round(city.current.risk_score) : "No data"}`;
            const boxWidth = Math.max(88, labelText.length * 6.4 + 18);

            return (
              <g
                key={city.slug}
                onClick={() => onSelectCity(city.slug)}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                aria-label={`${city.name}, ${city.country}: ${city.current.risk_score !== null ? `risk score ${city.current.risk_score} (${city.current.tier})` : "no data available"}`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectCity(city.slug);
                  }
                }}
              >
                {isSelected && (
                  <circle
                    cx={x}
                    cy={y}
                    r={17}
                    fill={tier.hex}
                    fillOpacity="0.16"
                    stroke={tier.hex}
                    strokeWidth="1.5"
                  />
                )}
                <circle
                  cx={x}
                  cy={y}
                  r={radius}
                  fill={tier.hex}
                  stroke="#ffffff"
                  strokeWidth={isSelected ? "2.5" : "2"}
                />
                <g transform={`translate(${labelX}, ${labelY})`}>
                  <rect
                    x={-boxWidth / 2}
                    y="-11"
                    width={boxWidth}
                    height="20"
                    rx="5"
                    fill={isSelected ? "#1b2026" : "#ffffff"}
                    fillOpacity={isSelected ? "0.94" : "0.9"}
                    stroke={isSelected ? "#1b2026" : "#d6cfc1"}
                    strokeWidth="1"
                  />
                  <text
                    x="0"
                    y="2.5"
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="600"
                    fill={isSelected ? "#ffffff" : "#1b2026"}
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {labelText}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
