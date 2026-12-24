"""Main ETL orchestrator for all active climate-health regions."""

from __future__ import annotations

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

# Regions that require CAMS air quality API calls (others are 100% meteorological)
_AEROSOL_MODULES = {"harmattan_v1", "smoke_basin_v1", "wet_bulb_v1"}


def _load_region_baselines(config: AppConfig, region: RegionConfig) -> BaselineStore:
    if region.baseline_file:
        path = config.settings.repo_root / region.baseline_file
        if path.exists():
            return BaselineStore.from_file(path)
    return BaselineStore({})


def run_pipeline(
    config: AppConfig,
    *,
    output_dir: Path,
    mock: bool = False,
    local_only: bool = False,
    region_filter: str | None = None,
    reference_date: date | None = None,
) -> dict[str, Any]:
    """Run the daily ETL pipeline for active regions, write outputs, and optionally upload to R2."""
    now_utc = datetime.now(UTC)
    now_iso = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    ref_date = reference_date or now_utc.date()
    ref_str = ref_date.isoformat()

    history_days = int(config.defaults.get("history_days", 76))
    forecast_days = int(config.defaults.get("forecast_days", 14))
    aq_forecast_days = int(config.defaults.get("air_quality_forecast_days", 5))

    wn2 = WeatherNext2Adapter(config.settings, mock_mode=mock)
    attribution = build_attribution(weathernext2_enabled=wn2.is_enabled, year=ref_date.year)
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
            "status": "ok",
            "checked_at_utc": now_iso,
            "detail": "Precomputed 1991-2020 ECMWF/ERA5_LAND/DAILY_AGGR baselines (4 regions)",
        },
        "weathernext_2": wn2.feed_status_entry(now_iso),
    }

    region_archive_map: dict[str, list[str]] = {}
    written_files: list[Path] = []
    processed_regions: list[str] = []

    with OpenMeteoClient() as om_client:
        for region in target_regions:
            if region.status != "active":
                continue

            scorer = get_city_scorer(region.index_module)
            baselines = _load_region_baselines(config, region)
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
                        history_days=history_days,
                        forecast_days=forecast_days,
                        aq_forecast_days=aq_forecast_days,
                    )
                    combined = fresh_records
                else:
                    fresh_records, notes = om_client.fetch_city_daily(
                        city,
                        ref_date,
                        past_days=history_days,
                        forecast_days=forecast_days,
                        aq_forecast_days=aq_forecast_days,
                        include_air_quality=needs_aq,
                        bearing_min_cw=bearing_min,
                        bearing_max_cw=bearing_max,
                    )
                    if notes.get("air_quality", "ok") != "ok":
                        aq_degraded = True
                    combined = state_cache.merge_and_save(
                        region.id, city.slug, fresh_records, ref_date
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

            city_summaries.sort(key=lambda c: c["current"]["risk_score"], reverse=True)
            scores = [c["current"]["risk_score"] for c in city_summaries]
            mean_score = round(sum(scores) / len(scores), 1) if scores else 0.0
            max_city = city_summaries[0] if city_summaries else None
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
                    "max_score": max_city["current"]["risk_score"] if max_city else 0.0,
                    "highest_risk_city": max_city["name"] if max_city else "",
                    "dominant_tier": tier_for_score(mean_score, region.thresholds.get("tiers")),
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
        "ECMWF ERA5-Land 1991-2020 Baselines (Google Earth Engine / Copernicus C3S)",
    ]
    if wn2.is_enabled:
        sources_used.append("Google DeepMind WeatherNext 2 (15-day meteorological ensemble)")

    manifest_payload = {
        "schema_version": config.schema_version,
        "generated_at_utc": now_iso,
        "last_updated_utc": now_iso,
        "run_mode": "mock" if mock else "live",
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
        "mode": "mock" if mock else "live",
        "regions_processed": processed_regions,
        "output_dir": str(output_dir),
        "written_count": len(written_files),
        "uploaded_count": len(uploaded_keys),
        "manifest_path": str(manifest_path),
    }
