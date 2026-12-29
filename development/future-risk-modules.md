# Future Risk Modules & Platform Expansion Notes

This document captures candidate climate-health exposure modules that are **100% compatible with the existing zero-cost stack** (Open-Meteo Free Forecast + CAMS Air Quality APIs under CC BY 4.0, precomputed 1991–2020 ECMWF ERA5-Land baselines in Google Earth Engine, Cloudflare R2 + single Worker + Static Assets).

Every module below follows the same non-clinical principle: **quantify outdoor atmospheric exposure risk (0–100 across `Low` / `Moderate` / `High` / `Extreme`), never clinical case counts or medical advice.**

---

## Candidate Modules for Later Builds

### 1. Urban Ozone & Photochemical Smog (`ozone_smog_v1`) — *High Priority*
- **Target Regions / Cities:** Mexico City (MX), Cairo (EG), Santiago (CL), Tehran (IR), Los Angeles (US)
- **Free Open-Meteo Inputs:**
  - Air Quality API (CAMS, 5-day forecast): `ozone`, `nitrogen_dioxide`, `pm2_5`, `uv_index`
  - Forecast API (16-day forecast): `temperature_2m`, `wind_speed_10m` (stagnation), `shortwave_radiation`
- **Proposed Sub-Score Weights (`full` Days 1–5):**
  1. Peak 8-hour Ground-Level Ozone (45% — WHO AQG 100 µg/m³, severe >160 µg/m³)
  2. NO₂ Precursor & Urban Co-Pollutant Load (20%)
  3. Solar Photochemical Potential: High $T_{\max}$ + UV / Shortwave Radiation (20%)
  4. Basin Wind Stagnation Persistence (15%)
- **Days 6–14 Handling:** Switches cleanly to `met_only` photochemical stagnation risk (High $T_{\max}$ + UV + calm winds), matching the `harmattan_v1` / `smoke_basin_v1` pattern.
- **Why Build It:** Strong cardiopulmonary and asthma relevance across major global megacities, with seasonal peaks that complement Harmattan and Winter Smoke seasons.

---

### 2. Extreme Cold-Snap & Heating-Smoke Stress (`cold_snap_v1`) — *High Priority*
- **Target Regions / Cities:** Ulaanbaatar (MN), Almaty (KZ), Bishkek (KG), El Alto / La Paz (BO), Kyiv (UA)
- **Free Open-Meteo Inputs:**
  - Forecast API: `temperature_2m` (minimum & mean), `apparent_temperature` / wind chill, `wind_speed_10m`, consecutive sub-freezing hours
  - Air Quality API (CAMS): `pm2_5`, `sulphur_dioxide`, `carbon_monoxide` (solid-fuel / coal heating surges)
- **Proposed Sub-Score Weights (`full` Days 1–5):**
  1. Extreme Wind-Chill & Overnight Cold Shock (35%)
  2. Multi-Day Freeze Persistence & Diurnal Drop vs. ERA5-Land 1991–2020 (25%)
  3. Solid-Fuel Heating Particulate & SO₂ Load (25%)
  4. Cold-Pool Air Stagnation (15%)
- **Days 6–14 Handling:** `met_only` cold-snap & stagnation risk beyond Day +5.
- **Why Build It:** Balances the portfolio with winter Northern Hemisphere and high-altitude Andean cardiovascular/respiratory cold stress, keeping the platform active year-round.

---

### 3. Compound Wildfire Smoke & Extreme Heat (`compound_heat_smoke_v1`)
- **Target Regions / Cities:** Athens (GR), Lisbon (PT), Phoenix (US), Sacramento (US), Sydney (AU)
- **Free Open-Meteo Inputs:**
  - Forecast API: `temperature_2m`, `relative_humidity_2m` (Vapor Pressure Deficit / fire-weather dryness), `temp_min_c` (overnight recovery deficit)
  - Air Quality API (CAMS): `pm2_5`, `carbon_monoxide`, `ozone`
- **Proposed Sub-Score Weights (`full` Days 1–5):**
  1. Compound Multiplier: Simultaneous High Heat ($T_{\max} \ge 35^\circ\text{C}$ / warm nights) × Smoke PM2.5 ($\ge 35\ \mu\text{g/m}^3$) (40%)
  2. Fine Wildfire Particulate & CO Load (25%)
  3. Thermal & Overnight Recovery Deficit (20%)
  4. Atmospheric Dryness / VPD Persistence (15%)
- **Why Build It:** Captures the dangerous "closed-window trap" where keeping windows closed against wildfire smoke intensifies indoor heat stress without air conditioning.

---

### 4. Post-Flood Waterborne Climate Windows (`flood_waterborne_v1`)
- **Target Regions / Cities:** Beira (MZ), Port-au-Prince (HT), Karachi (PK), Dhaka (BD), Lilongwe (MW)
- **Free Open-Meteo Inputs:**
  - Forecast API (16-day, 100% meteorological): `precipitation` (3-day extreme bursts & 14-day cumulative anomalies vs. ERA5-Land), `temperature_2m`, `relative_humidity_2m`
- **Proposed Sub-Score Weights (Full 14-Day Coverage):**
  1. 3-Day Extreme Rainfall Burst / Runoff Anomaly (40%)
  2. 14-Day Saturated-Ground Precipitation Load (25%)
  3. Warm Surface Water / Ambient Thermal Band ($T_{\text{mean}} > 24^\circ\text{C}$) (20%)
  4. Persistent Humid Post-Rain Stagnation (15%)
- **Caveat:** Must retain an especially clear disclaimer that this measures *hydro-meteorological flood-stagnation conditions*, not water quality testing or clinical cholera/leptospirosis surveillance.

---

### 5. European Aeroallergen Pollen Load (`pollen_v1`)
- **Target Regions / Cities:** London (UK), Paris (FR), Berlin (DE), Milan (IT), Madrid (ES)
- **Free Open-Meteo Inputs:**
  - Air Quality API (**CAMS Europe** — note: pollen fields are available only within the European CAMS domain): `alder_pollen`, `birch_pollen`, `grass_pollen`, `mugwort_pollen`, `olive_pollen`, `ragweed_pollen`
  - Forecast API: `wind_speed_10m` (dispersion), `precipitation` (rain washout), `relative_humidity_2m`
- **Proposed Sub-Score Weights (`full` Days 1–4 CAMS Europe horizon):**
  1. Peak Active Aeroallergen Pollen Index (50%)
  2. Dry Windy Dispersion Conditions (25%)
  3. Multi-Day No-Washout Streak (15%)
  4. Urban Co-Irritant (NO₂ / O₃) Amplification (10%)
- **Why Build It:** Very high organic search demand in spring–autumn across Europe (strong SEO tailwind for the platform) with zero extra API cost.

---

## Standard Onboarding Checklist for Any New Module

1. Add the region definition, 5 representative cities (`lat`, `lon`, `buffer_km`), and thresholds to `config/regions.json`.
2. Precompute `config/baselines/<region>_era5_1991_2020.json` via `uv run hww-etl compute-baselines --region <id>`.
3. Implement `etl/src/hww_etl/indices/<module>.py`, register it in `etl/src/hww_etl/indices/registry.py`, and add a `--mock` profile in `etl/src/hww_etl/sources/mock_generator.py`.
4. Add unit tests in `etl/tests/` and verify `uv run hww-etl validate`.
5. Add viewport bounds to `web/src/components/RegionMap.tsx`, card/chart configuration to `CityCard.tsx` and `CityDetailPanel.tsx`, and the formula tab to `MethodologyMcpTab.tsx`.
6. Add a sourced explanation to `schemas/why-it-matters.ts` (used by the site, MCP and Markdown pages).
7. Update `KNOWN_REGIONS` in `web/src/lib/seo.ts` (Worker `/sitemap.xml`, `/llms.txt`, `/llms-full.txt`, and `/mcp` pick up the new region automatically from `v1/manifest.json`).
