"""Main ETL orchestrator for all active climate-health regions."""

from __future__ import annotations

import json
import logging
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

from hww_etl.attribution import build_attribution
from hww_etl.config import AppConfig, RegionConfig
from hww_etl.indices.common import tier_for_score
from hww_etl.indices.registry import get_city_scorer
from hww_etl.sources.gee_era5 import BaselineStore
from hww_etl.sources.mock_generator import generate_mock_city_series
from hww_etl.sources.open_meteo import OpenMeteoClient
from hww_etl.sources.weathernext2 import WeatherNext2Adapter
from hww_etl.storage.r2_uploader import upload_directory_to_r2
from hww_etl.storage.state_cache import RollingStateCache
from hww_etl.storage.writer import (
    list_existing_archives,
    write_manifest,
    write_region_artifacts,
)

logger = logging.getLogger(__name__)

# Extra days fetched so the first published day already has a full 14-day rain window
_WARMUP_DAYS = 14

# Regions that require CAMS air quality API calls (others are 100% meteorological)
_AEROSOL_MODULES = {"harmattan_v1", "smoke_basin_v1", "wet_bulb_v1"}


def _load_region_baselines(config: AppConfig, region: RegionConfig) -> BaselineStore:
    if region.baseline_file:
        path = config.settings.repo_root / region.baseline_file
        if path.exists():
            return BaselineStore.from_file(path)
    return BaselineStore({})


def _load_previous_manifest(output_dir: Path) -> dict[str, Any]:
    path = output_dir / "v1" / "manifest.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def run_pipeline(
    config: AppConfig,
    *,
    output_dir: Path,
    mock: bool = False,
    local_only: bool = False,
    region_filter: str | None = None,
    reference_date: date | None = None,
) -> dict[str, Any]:
    """Run the daily ETL pipeline for active regions, write outputs, and optionally upload to R2.

    Mock runs and backfills (a past `reference_date`) are always local-only, and backfills leave
    the rolling cache untouched.
    """
    now_utc = datetime.now(UTC)
    now_iso = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    ref_date = reference_date or now_utc.date()
    ref_str = ref_date.isoformat()
    run_mode = "mock" if mock else "live"

    if not mock and ref_date > now_utc.date():
        raise ValueError(f"Reference date {ref_str} is in the future; forecasts can't be stored as observations.")
    is_backfill = not mock and ref_date < now_utc.date()
    if is_backfill and output_dir.resolve() == (config.settings.repo_root / "dist-data").resolve():
        raise ValueError("Backfills can't write to dist-data, which holds the current live data. Use another --output-dir.")
    if mock or is_backfill:
        local_only = True

    previous_manifest = _load_previous_manifest(output_dir)
    if previous_manifest.get("run_mode", run_mode) != run_mode:
        raise ValueError(
            f"{output_dir} already holds {previous_manifest['run_mode']} data; "
            f"use a different --output-dir for {run_mode} data so the two never mix."
        )

    history_days = int(config.defaults.get("history_days", 76))
    forecast_days = int(config.defaults.get("forecast_days", 14))
    aq_forecast_days = int(config.defaults.get("air_quality_forecast_days", 5))

    wn2 = WeatherNext2Adapter(config.settings, mock_mode=mock)
    region_baselines = {r.id: _load_region_baselines(config, r) for r in config.active_regions()}
    measured_regions = [rid for rid, b in region_baselines.items() if b.is_measured]
    attribution = build_attribution(
        weathernext2_enabled=wn2.is_enabled,
        era5_enabled=bool(measured_regions),
        year=ref_date.year,
    )
    state_cache = RollingStateCache(config.settings.state_dir)

    target_regions = (
        [config.get_region(region_filter)]
        if region_filter
        else config.active_regions()
    )

    feed_status: dict[str, dict[str, Any]] = {
        "open_meteo_forecast": {
            "status": "mock" if mock else "ok",
            "checked_at_utc": now_iso,
            "detail": "Synthetic 4-region atmospheric fixture (--mock)" if mock else "Open-Meteo /v1/forecast",
        },
        "open_meteo_air_quality": {
            "status": "mock" if mock else "ok",
            "checked_at_utc": now_iso,
            "detail": "Synthetic CAMS dust/PM2.5/CO fixture (5-day forecast horizon)" if mock else "Open-Meteo CAMS /v1/air-quality",
        },
        "gee_era5_land_baselines": {
            "status": "ok" if measured_regions else "disabled",
            "checked_at_utc": now_iso,
            "detail": (
                f"1991-2020 ERA5-Land baselines for: {', '.join(measured_regions)}"
                if measured_regions
                else "No measured climatology baselines yet, so no seasonal comparison is published."
            ),
        },
        "weathernext_2": wn2.feed_status_entry(now_iso),
    }

    region_archive_map: dict[str, list[str]] = {}
    written_files: list[Path] = []
    processed_regions: list[str] = []
    weather_failures: list[str] = []
    cities_fetched = 0

    with OpenMeteoClient() as om_client:
        for region in target_regions:
            if region.status != "active":
                continue

            scorer = get_city_scorer(region.index_module)
            baselines = region_baselines[region.id]
            bearing_cfg = region.thresholds.get("harmattan_bearing_deg", {})
            bearing_min = float(bearing_cfg.get("min_cw", 345.0))
            bearing_max = float(bearing_cfg.get("max_cw", 75.0))
            needs_aq = region.index_module in _AEROSOL_MODULES

            city_summaries: list[dict[str, Any]] = []
            series_payloads: dict[str, dict[str, Any]] = {}
            archive_rows: list[dict[str, Any]] = []
            aq_degraded = False

            for city in region.cities:
                if mock:
                    fresh_records = generate_mock_city_series(
                        city,
                        ref_date,
                        region=region,
                        history_days=history_days + _WARMUP_DAYS,
                        forecast_days=forecast_days,
                        aq_forecast_days=aq_forecast_days,
                    )
                    combined = fresh_records
                else:
                    try:
                        fresh_records, notes = om_client.fetch_city_daily(
                            city,
                            ref_date,
                            past_days=history_days + _WARMUP_DAYS + (now_utc.date() - ref_date).days,
                            forecast_days=forecast_days,
                            aq_forecast_days=aq_forecast_days,
                            include_air_quality=needs_aq,
                            bearing_min_cw=bearing_min,
                            bearing_max_cw=bearing_max,
                        )
                    except Exception as exc:  # noqa: BLE001
                        # One city's outage must not stop the rest: publish its cached history instead
                        logger.warning("Weather fetch failed for %s/%s: %s", region.id, city.slug, exc)
                        weather_failures.append(f"{region.id}/{city.slug}")
                        cached = state_cache.load_observed(region.id, city.slug)
                        combined = [cached[d] for d in sorted(cached) if d <= ref_str]
                    else:
                        cities_fetched += 1
                        if notes.get("air_quality", "ok") != "ok":
                            aq_degraded = True
                        combined = state_cache.merge_and_save(
                            region.id, city.slug, fresh_records, ref_date, save=not is_backfill
                        )

                forecast_only = [r for r in combined if r.date > ref_str]
                exceedance = wn2.get_exceedance(region, city, ref_date, forecast_only)

                scored = scorer(
                    region,
                    city,
                    combined,
                    baselines,
                    ref_date,
                    exceedance,
                )
                city_summaries.append(scored.summary)
                archive_rows.append(scored.archive_row)
                series_payloads[city.slug] = {
                    "schema_version": config.schema_version,
                    "region_id": region.id,
                    "index_module": region.index_module,
                    "generated_at_utc": now_iso,
                    "reference_date_utc": ref_str,
                    "attribution": attribution,
                    "city": {
                        "slug": city.slug,
                        "name": city.name,
                        "country": city.country,
                        "country_code": city.country_code,
                        "lat": city.lat,
                        "lon": city.lon,
                    },
                    "points": scored.series_points,
                }

            if aq_degraded:
                feed_status["open_meteo_air_quality"] = {
                    "status": "degraded",
                    "checked_at_utc": now_iso,
                    "detail": "One or more CAMS air-quality queries fell back to meteorological-only scoring.",
                }

            # Highest risk first; cities without a score go last and are left out of regional stats
            city_summaries.sort(
                key=lambda c: -1.0 if c["current"]["risk_score"] is None else c["current"]["risk_score"],
                reverse=True,
            )
            scores = [c["current"]["risk_score"] for c in city_summaries if c["current"]["risk_score"] is not None]
            mean_score = round(sum(scores) / len(scores), 1) if scores else None
            max_city = city_summaries[0] if scores else None
            active_alerts = sum(1 for s in scores if s >= 50.0)

            summary_payload = {
                "schema_version": config.schema_version,
                "region_id": region.id,
                "region_name": region.name,
                "index_module": region.index_module,
                "index_name": region.index_name,
                "generated_at_utc": now_iso,
                "reference_date_utc": ref_str,
                "latest_archive_date": ref_str,
                "disclaimer": region.disclaimer,
                "attribution": attribution,
                "regional_overview": {
                    "mean_score": mean_score,
                    "max_score": max_city["current"]["risk_score"] if max_city else None,
                    "highest_risk_city": max_city["name"] if max_city else "",
                    "dominant_tier": (
                        tier_for_score(mean_score, region.thresholds.get("tiers"))
                        if mean_score is not None
                        else None
                    ),
                    "active_alerts_count": active_alerts,
                },
                "cities": city_summaries,
            }

            written_files.extend(
                write_region_artifacts(
                    output_dir=output_dir,
                    schemas_dir=config.settings.schemas_dir,
                    region_id=region.id,
                    reference_date_str=ref_str,
                    summary_payload=summary_payload,
                    series_payloads=series_payloads,
                    archive_rows=archive_rows,
                )
            )
            region_archive_map[region.id] = list_existing_archives(output_dir, region.id)
            processed_regions.append(region.id)

    if weather_failures and not cities_fetched:
        raise RuntimeError(f"Every weather fetch failed ({len(weather_failures)} cities); nothing was published.")
    if weather_failures:
        feed_status["open_meteo_forecast"] = {
            "status": "degraded",
            "checked_at_utc": now_iso,
            "detail": f"No new weather data for: {', '.join(weather_failures)}. Showing recent cached days where possible.",
        }

    # Regions skipped by --region keep their own older timestamp instead of looking freshly updated
    previous_updates = {
        r["id"]: r.get("last_updated_utc") or (previous_manifest["last_updated_utc"] if r.get("latest_archive_date") else None)
        for r in previous_manifest.get("regions", [])
    }
    refreshed = {
        r.id
        for r in config.regions
        if r.id in processed_regions and any(f"{r.id}/{c.slug}" not in weather_failures for c in r.cities)
    }
    manifest_regions: list[dict[str, Any]] = []
    for region in config.regions:
        archives = region_archive_map.get(region.id) or list_existing_archives(output_dir, region.id)
        manifest_regions.append(
            {
                "id": region.id,
                "name": region.name,
                "short_name": region.short_name,
                "subtitle": region.subtitle,
                "status": region.status,
                "index_module": region.index_module,
                "index_name": region.index_name,
                "last_updated_utc": now_iso if region.id in refreshed else previous_updates.get(region.id),
                "latest_archive_date": archives[-1] if archives else None,
                "available_archives": archives[-30:],
                "cities": [
                    {
                        "slug": c.slug,
                        "name": c.name,
                        "country": c.country,
                        "country_code": c.country_code,
                        "lat": c.lat,
                        "lon": c.lon,
                    }
                    for c in region.cities
                ],
            }
        )

    sources_used = [
        "Open-Meteo Forecast API (CC BY 4.0)",
        "Open-Meteo CAMS Air Quality API (CC BY 4.0 / Copernicus CAMS)",
    ]
    if measured_regions:
        sources_used.append("ECMWF ERA5-Land 1991-2020 Baselines (Google Earth Engine / Copernicus C3S)")
    if wn2.is_enabled:
        sources_used.append("Google DeepMind WeatherNext 2 (15-day meteorological ensemble)")

    manifest_payload = {
        "schema_version": config.schema_version,
        "generated_at_utc": now_iso,
        # The oldest active region decides overall freshness
        "last_updated_utc": min(
            (r["last_updated_utc"] for r in manifest_regions if r["status"] == "active" and r["last_updated_utc"]),
            default=now_iso,
        ),
        "run_mode": run_mode,
        "freshness_thresholds_hours": config.defaults.get(
            "freshness_thresholds_hours", {"fresh_max": 30, "stale_max": 72}
        ),
        "sources_used": sources_used,
        "feed_status": feed_status,
        "attribution": attribution,
        "regions": manifest_regions,
    }

    manifest_path = write_manifest(output_dir, config.settings.schemas_dir, manifest_payload)
    written_files.append(manifest_path)

    uploaded_keys: list[str] = []
    if not local_only:
        uploaded_keys = upload_directory_to_r2(output_dir, config.settings)

    return {
        "reference_date_utc": ref_str,
        "mode": run_mode,
        "regions_processed": processed_regions,
        "weather_failures": weather_failures,
        "output_dir": str(output_dir),
        "written_count": len(written_files),
        "uploaded_count": len(uploaded_keys),
        "manifest_path": str(manifest_path),
    }
