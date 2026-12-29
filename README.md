# Human Weather Wellness Monitor

An open-source, strictly **non-commercial**, zero-cost atmospheric exposure platform tracking physiological weather stress in climate-vulnerable regions.

- **4 Active Climate-Health Modules (20 Cities):**
  1. **West Africa / Sahel (`sahel`, `harmattan_v1`):** Niamey, Ouagadougou, Bamako, Kano, N'Djamena
  2. **South Asia Wet-Bulb Heat (`south-asia-heat`, `wet_bulb_v1`):** Jacobabad, New Delhi, Lahore, Kolkata, Dhaka
  3. **Tropical Arbovirus Windows (`tropical-arbovirus`, `arbovirus_v1`):** Manaus, Rio de Janeiro, Medellín, Guayaquil, San Juan
  4. **Urban Smoke & Inversion Basins (`urban-smoke-basins`, `smoke_basin_v1`):** Chiang Mai, Chiang Rai, Vientiane, Kathmandu, Hanoi
- **Important Disclaimer:** This platform tracks **atmospheric exposure risk** (wind regimes, aridity/RH, Stull wet-bulb heat, Aedes thermal-rainfall suitability windows, and mineral dust/smoke PM loading). It does **not** report or forecast clinical case counts or medical advice.

---

## Architecture (\$0/month Serving Stack)

```text
Ubuntu Desktop (Daily systemd timer / cron)
  └─ etl/ (Python + uv)
       ├─ Open-Meteo Forecast (14d ahead) & CAMS Air Quality (~4 full days ahead)  [CC BY 4.0, no key]
       ├─ 1991–2020 ERA5-Land normals, for "compared to normal" (computed once, committed)
       ├─ Local rolling state cache (.hww-state/) so 90d history survives outages
       └─ Schema-validated JSON + archive CSV ─▶ Cloudflare R2 (hww-data, manifest uploaded last)

Cloudflare Free Tier (Single Worker + Static Assets)
  ├─ Static Assets (web/dist)         ── Free & unlimited (served BEFORE Worker)
  ├─ GET /api/v1/manifest             ── Edge cached (5m) + CC BY 4.0 headers
  ├─ GET /api/v1/pressure             ── All 20 cities in one file (1h)
  ├─ GET /api/v1/regions/:r/summary   ── Edge cached (1h)
  ├─ GET /api/v1/regions/:r/series/:c ── Edge cached (1h)
  ├─ GET /api/v1/regions/:r/archive/:date.csv ── Immutable cached (24h)
  ├─ POST /mcp                        ── Authless Streamable HTTP MCP (JSON-RPC 2.0)
  └─ SEO & GEO Endpoints              ── /robots.txt, /sitemap.xml, /llms.txt, /llms-full.txt, /regions/:r.md, /.well-known/mcp.json
```

---

## Monorepo Layout

| Path | Purpose |
| :--- | :--- |
| `config/regions.json` | Declarative regions (active & planned), city coordinates/buffers, and index thresholds |
| `config/baselines/` | 1991–2020 ERA5-Land temperature and humidity normals, built by `compute-baselines` |
| `schemas/` | Draft 2020-12 JSON Schemas + shared TypeScript definitions (`types.ts`) |
| `etl/` | Python 3.12 (`uv`) daily ETL pipeline, `harmattan_v1` scorer, R2 uploader, and Ubuntu `systemd` units |
| `worker/` | Unified Cloudflare Worker serving REST API v1, Remote `/mcp`, and Static Assets |
| `web/` | React + TypeScript + Vite + Tailwind CSS + Recharts dashboard |

---

## 1. Local Development Quickstart (No Credentials Required)

### Generate & Validate Mock Data
```bash
cd etl
uv sync --extra dev
uv run pytest
uv run hww-etl run --mock
uv run hww-etl validate --data-dir ../dist-data/mock
```
Mock data is never uploaded. Outputs are written to `dist-data/mock/v1/` (regional summary, 5× 90-day city series, daily CSV archive, and `manifest.json`).

### Run the Cloudflare Worker Locally (REST + `/mcp`)
```bash
cd worker
npm install
npm run test
npm run seed:local-r2 -- --mock   # Loads dist-data/mock/v1/ (omit --mock for live dist-data/v1/)
npm run dev               # Starts Worker on http://127.0.0.1:8787
```

Verify REST & MCP locally:
```bash
curl -s http://127.0.0.1:8787/api/v1/manifest | jq '.last_updated_utc, .attribution.open_meteo'
curl -s http://127.0.0.1:8787/api/v1/regions/sahel/summary | jq '.regional_overview'
curl -s -X POST http://127.0.0.1:8787/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq '.result.tools[].name'
```

### Run the React Dashboard Locally
```bash
cd web
npm install
npm run dev               # http://127.0.0.1:5173 (proxies /api and /mcp to :8787)
```
In dev mode, if `wrangler dev` isn't running, the UI automatically falls back to `web/public/mock-data/v1/`.

---

## 2. Ubuntu Desktop Setup (Daily Data Maintenance)

### Step A — Configure `.env`
```bash
cp .env.example .env
```
Fill in your **Cloudflare R2** API token values (`R2_ENDPOINT_URL`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`).

Optional keys:
- **Dead-man's-switch alert (recommended):** Create a free check at [healthchecks.io](https://healthchecks.io/) and paste its ping URL into `HEALTHCHECK_PING_URL`.

Test a live fetch locally before enabling uploads:
```bash
cd etl
uv run hww-etl run --local-only   # Fetches live Open-Meteo Forecast + CAMS Air Quality
uv run hww-etl run                # Fetches live data and uploads to Cloudflare R2
```

What to expect from daily runs:
- **One city fails:** its cached data is used, marked `stale` for up to 2 days and then `unavailable`. Other cities publish normally.
- **Every city fails:** nothing is published, and the run exits with an error.
- **Missing inputs:** the score is `null` (`unavailable`), never "Low".
- **`--date YYYY-MM-DD`:** backfills a past day into `dist-data/backfill/<date>/`. It never uploads or changes the cache.

### Compared to normal
Each city's average temperature and humidity are compared with the 1991–2020 average for the time of year. The results are in `vs_normal` (`pressure.json`), `climatology_anomaly` (regional summaries) and every day of the city series, so the API and MCP both carry them.

- **Source:** ERA5-Land through Open-Meteo, with no key. Daily runs only read the committed files in `config/baselines/`.
- **Correction:** the daily feed and ERA5-Land differ systematically in some cities, so each month's normal is shifted by their average difference from December 2024 to November 2026. Earlier years are left out because the feed itself shifted in many cities around November 2024. If that difference changes too much from year to year, the month is left `null` and nothing is claimed.
- **Wording:** within one standard deviation is "near normal"; two or more is "much warmer", "much drier" and so on.
- **Not covered:** risk scores, wind, rain, dust and smoke have no normals.

The normals only need recomputing if a city is added or Open-Meteo changes its forecast models a lot. It takes several minutes because of Open-Meteo's rate limits:
```bash
uv run hww-etl compute-baselines                  # all active regions
uv run hww-etl compute-baselines --region sahel   # just one
```

### Why it matters
The health explanations, with a source for every claim, live in `schemas/why-it-matters.ts`. The site, the MCP tools, `/llms.txt`, the Markdown pages (`/regions/sahel.md`) and the HTML that crawlers read all use that one file. Check claims against their sources before changing them.

### Step B — Schedule Daily Runs (Recommended: `systemd` User Timer)
A `systemd` user timer with `Persistent=true` is preferred over plain `cron` on a desktop because missed runs catch up automatically when the Ubuntu machine wakes up.

```bash
mkdir -p ~/.config/systemd/user
cp etl/scripts/hww-etl.service ~/.config/systemd/user/
cp etl/scripts/hww-etl.timer ~/.config/systemd/user/

# Edit WorkingDirectory / ExecStart if your clone is not at ~/human-weather-wellness
systemctl --user daemon-reload
systemctl --user enable --now hww-etl.timer
systemctl --user list-timers hww-etl.timer
```

#### Alternative: Standard `crontab`
```cron
# Run daily at 06:15 UTC with flock overlap guard
15 6 * * * /home/<user>/human-weather-wellness/etl/scripts/run-daily.sh >> /home/<user>/hww-etl.log 2>&1
```

---

## 3. Deploying to Cloudflare (Free Tier)

1. **Authenticate Wrangler & create the R2 bucket:**
   ```bash
   cd worker
   npx wrangler login
   npx wrangler r2 bucket create hww-data
   ```
2. **Push your first live dataset from Ubuntu:**
   ```bash
   cd etl
   uv run hww-etl run
   ```
3. **Build the static frontend and deploy the unified Worker:**
   ```bash
   npm run deploy    # Runs `web` production build then `worker` wrangler deploy
   ```
4. **Custom domain:** `humanweatherwellness.org` is set in `worker/wrangler.toml`, so the first deploy connects it. The domain must be in the same Cloudflare account.
5. **Protect your free tier with a free Cloudflare WAF Rate Limit rule:**
   In Cloudflare Dashboard → Security → WAF → Rate limiting rules, add one free rule matching every URI Path that does not start with `/assets/` (e.g., 60 requests / 10 seconds per IP → Block for the longest time your plan offers). Pages, the API and MCP all run the Worker; files under `/assets/` don't, and stay free and unlimited.

6. **Redirect `www` to the main address:** the site lives at `humanweatherwellness.org` (set in `worker/wrangler.toml`). In DNS, add a proxied `AAAA` record named `www` pointing to `100::`. Then in Rules → Redirect Rules, use the "Redirect from WWW to root" template with a 301.

### Updating the MCP Registry listing
The MCP server is listed at [registry.modelcontextprotocol.io](https://registry.modelcontextprotocol.io) as `org.humanweatherwellness/weather-health`, from `server.json`. To change the listing, raise `version` in `server.json`, then run `mcp-publisher login http --domain humanweatherwellness.org` with the private key in `MCP_PRIVATE_KEY`, and `mcp-publisher publish`. The matching public key is served at `/.well-known/mcp-registry-auth`. Never commit the private key.

---

## 4. Extending to Additional Regions

To activate **South Asia Wet-Bulb Heat**, **Tropical Arbovirus Windows**, or **Urban Smoke Basins**:
1. Implement the region's scorer in `etl/src/hww_etl/indices/<module>.py` and register it in `etl/src/hww_etl/indices/registry.py`.
2. Precompute its 1991–2020 ERA5-Land baseline with `uv run hww-etl compute-baselines --region <id>`.
3. Flip `"status": "active"` in `config/regions.json`. R2 keys (`v1/regions/<id>/...`), Worker routes, MCP tools, and the React Region Selector automatically pick up the new region.

---

## Data Attribution & License

- **Code:** MIT License (`LICENSE`).
- **Fonts:** Plus Jakarta Sans, Source Serif 4 and JetBrains Mono, self-hosted under the SIL Open Font License (`web/public/font-licenses.txt`).
- **Open-Meteo (CC BY 4.0):** Weather & air quality forecast data provided by [Open-Meteo.com](https://open-meteo.com/en/terms) under **CC BY 4.0** (strictly non-commercial).
- **Copernicus CAMS & C3S:** Contains modified Copernicus Atmosphere Monitoring Service (CAMS) information.
