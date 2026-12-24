"""Shared scoring utilities, Stull (2011) wet-bulb physics, and payload builders."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date
from typing import Any

from hww_etl.config import CityConfig, RegionConfig
from hww_etl.models import DailyObservation
from hww_etl.sources.gee_era5 import BaselineStore, zscore


def clamp(val: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, val))


def piecewise_linear(val: float, knots: list[tuple[float, float]]) -> float:
    """Evaluate a piecewise-linear curve defined by sorted (x, y) knots."""
    if val <= knots[0][0]:
        return knots[0][1]
    for i in range(1, len(knots)):
        x0, y0 = knots[i - 1]
        x1, y1 = knots[i]
        if val <= x1:
            t = (val - x0) / max(1e-9, (x1 - x0))
            return y0 + t * (y1 - y0)
    return knots[-1][1]


def stull_wet_bulb_c(temp_c: float, rh_pct: float) -> float:
    """Compute Stull (2011) wet-bulb temperature (°C) from 2m air temp (°C) and RH (%).

    Accurate to ±0.3°C across RH 5–99% and T −20..50°C at standard sea-level pressure.
    """
    rh = max(5.0, min(100.0, rh_pct))
    tw = (
        temp_c * math.atan(0.151977 * math.sqrt(rh + 8.313659))
        + math.atan(temp_c + rh)
        - math.atan(rh - 1.676331)
        + 0.00391838 * (rh**1.5) * math.atan(0.023101 * rh)
        - 4.686035
    )
    return round(tw, 2)


def tier_for_score(score: float, tiers_cfg: list[dict[str, Any]] | None = None) -> str:
    if tiers_cfg:
        for t in tiers_cfg:
            if float(t["min"]) <= score <= float(t["max"]):
                return str(t["tier"])
    if score >= 75.0:
        return "Extreme"
    if score >= 50.0:
        return "High"
    if score >= 25.0:
        return "Moderate"
    return "Low"


@dataclass
class ScoredCityOutput:
    summary: dict[str, Any]
    series_points: list[dict[str, Any]]
    archive_row: dict[str, Any]


def assemble_city_output(
    *,
    region: RegionConfig,
    city: CityConfig,
    scored_days: list[dict[str, Any]],
    baselines: BaselineStore,
    reference_date: date,
    ensemble_exceedance: dict[str, Any] | None,
) -> ScoredCityOutput:
    """Assemble standardized summary, 90-day series, and flat CSV archive row for any region."""
    ref_str = reference_date.isoformat()
    current_candidates = [d for d in scored_days if d["obs"].date <= ref_str]
    current_day = current_candidates[-1] if current_candidates else scored_days[0]
    current_dt = current_day["dt"]

    outlook_days = [d for d in scored_days if d["dt"] > current_dt][:14]
    outlook_payload = [
        {
            "date": d["obs"].date,
            "day_offset": (d["dt"] - current_dt).days,
            "risk_score": d["risk_score"],
            "tier": d["tier"],
            "data_coverage": d["data_coverage"],
            "rh_min_pct": d["obs"].rh_min_pct,
            "pm10_mean_ugm3": d["obs"].pm10_mean_ugm3,
            "pm25_mean_ugm3": d["obs"].pm25_mean_ugm3,
            "dust_mean_ugm3": d["obs"].dust_mean_ugm3,
            "wet_bulb_max_c": d["obs"].wet_bulb_max_c,
            "precip_sum_mm": d["obs"].precip_sum_mm,
        }
        for d in outlook_days
    ]

    ten_day_window = outlook_days[:10] if outlook_days else [current_day]
    peak_entry = max(ten_day_window, key=lambda d: d["risk_score"])
    mean_next_10 = sum(d["risk_score"] for d in ten_day_window) / len(ten_day_window)
    delta_10d = round(mean_next_10 - current_day["risk_score"], 1)
    if delta_10d >= 3.5:
        trend_dir = "rising"
    elif delta_10d <= -3.5:
        trend_dir = "falling"
    else:
        trend_dir = "steady"

    c_obs: DailyObservation = current_day["obs"]
    c_clim = current_day["clim"]
    temp_mean = c_obs.effective_temp_mean_c
    streak_days = current_day.get("streak_days", 0)
    precip_14d = current_day.get("precip_14d_mm")

    city_summary = {
        "slug": city.slug,
        "name": city.name,
        "country": city.country,
        "country_code": city.country_code,
        "lat": city.lat,
        "lon": city.lon,
        "current": {
            "date": c_obs.date,
            "risk_score": current_day["risk_score"],
            "tier": current_day["tier"],
            "data_coverage": current_day["data_coverage"],
            "primary_driver": current_day["primary_driver"],
            "drivers": current_day["drivers"],
            "sub_scores": current_day["sub_scores"],
            "components": current_day["components"],
            "metrics": {
                "rh_min_pct": c_obs.rh_min_pct,
                "rh_mean_pct": c_obs.rh_mean_pct,
                "temp_min_c": c_obs.temp_min_c,
                "temp_max_c": c_obs.temp_max_c,
                "temp_mean_c": temp_mean,
                "diurnal_swing_c": c_obs.diurnal_swing_c,
                "wet_bulb_max_c": c_obs.wet_bulb_max_c,
                "wet_bulb_mean_c": c_obs.wet_bulb_mean_c,
                "precip_sum_mm": c_obs.precip_sum_mm,
                "precip_14d_mm": precip_14d,
                "wind_speed_mean_kmh": c_obs.wind_speed_mean_kmh,
                "wind_dir_dominant_deg": c_obs.wind_dir_dominant_deg,
                "harmattan_wind_hours": c_obs.harmattan_wind_hours,
                "consecutive_harmattan_days": current_day.get("consec_days"),
                "streak_days": streak_days,
                "pm10_mean_ugm3": c_obs.pm10_mean_ugm3,
                "pm10_max_ugm3": c_obs.pm10_max_ugm3,
                "pm25_mean_ugm3": c_obs.pm25_mean_ugm3,
                "dust_mean_ugm3": c_obs.dust_mean_ugm3,
                "dust_max_ugm3": c_obs.dust_max_ugm3,
                "co_mean_ugm3": c_obs.co_mean_ugm3,
                "uv_index_max": c_obs.uv_index_max,
            },
        },
        "trend_10d": {
            "direction": trend_dir,
            "delta_points": delta_10d,
            "peak_score": peak_entry["risk_score"],
            "peak_date": peak_entry["obs"].date,
        },
        "climatology_anomaly": {
            "baseline_period": baselines.period,
            "rh_zscore": zscore(c_obs.rh_mean_pct, c_clim.rh_mean, c_clim.rh_std),
            "temp_zscore": zscore(temp_mean, c_clim.temp_mean, c_clim.temp_std),
            "wind_zscore": zscore(c_obs.wind_speed_mean_kmh, c_clim.wind_mean, c_clim.wind_std),
            "risk_p50_baseline": c_clim.risk_p50,
            "risk_p90_baseline": c_clim.risk_p90,
        },
        "ensemble_exceedance": ensemble_exceedance,
        "outlook_14d": outlook_payload,
    }

    series_points = [
        {
            "date": d["obs"].date,
            "kind": d["obs"].kind,
            "data_coverage": d["data_coverage"],
            "risk_score": d["risk_score"],
            "tier": d["tier"],
            "clim_p10": d["clim"].risk_p10,
            "clim_p50": d["clim"].risk_p50,
            "clim_p90": d["clim"].risk_p90,
            "rh_min_pct": d["obs"].rh_min_pct,
            "rh_mean_pct": d["obs"].rh_mean_pct,
            "temp_min_c": d["obs"].temp_min_c,
            "temp_max_c": d["obs"].temp_max_c,
            "temp_mean_c": d["obs"].effective_temp_mean_c,
            "diurnal_swing_c": d["obs"].diurnal_swing_c,
            "wet_bulb_max_c": d["obs"].wet_bulb_max_c,
            "wet_bulb_mean_c": d["obs"].wet_bulb_mean_c,
            "precip_sum_mm": d["obs"].precip_sum_mm,
            "precip_14d_mm": d.get("precip_14d_mm"),
            "wind_speed_mean_kmh": d["obs"].wind_speed_mean_kmh,
            "wind_dir_dominant_deg": d["obs"].wind_dir_dominant_deg,
            "pm10_mean_ugm3": d["obs"].pm10_mean_ugm3,
            "pm25_mean_ugm3": d["obs"].pm25_mean_ugm3,
            "dust_mean_ugm3": d["obs"].dust_mean_ugm3,
            "co_mean_ugm3": d["obs"].co_mean_ugm3,
            "uv_index_max": d["obs"].uv_index_max,
        }
        for d in scored_days[-90:]
    ]

    archive_row = {
        "date_utc": c_obs.date,
        "region_id": region.id,
        "index_module": region.index_module,
        "city_slug": city.slug,
        "city_name": city.name,
        "country": city.country,
        "lat": city.lat,
        "lon": city.lon,
        "risk_score": current_day["risk_score"],
        "tier": current_day["tier"],
        "data_coverage": current_day["data_coverage"],
        "primary_driver": current_day["primary_driver"],
        "rh_min_pct": c_obs.rh_min_pct,
        "rh_mean_pct": c_obs.rh_mean_pct,
        "temp_min_c": c_obs.temp_min_c,
        "temp_max_c": c_obs.temp_max_c,
        "diurnal_swing_c": c_obs.diurnal_swing_c,
        "wet_bulb_max_c": c_obs.wet_bulb_max_c,
        "precip_sum_mm": c_obs.precip_sum_mm,
        "precip_14d_mm": precip_14d,
        "wind_speed_mean_kmh": c_obs.wind_speed_mean_kmh,
        "wind_dir_dominant_deg": c_obs.wind_dir_dominant_deg,
        "streak_days": streak_days,
        "pm10_mean_ugm3": c_obs.pm10_mean_ugm3,
        "pm25_mean_ugm3": c_obs.pm25_mean_ugm3,
        "dust_mean_ugm3": c_obs.dust_mean_ugm3,
        "co_mean_ugm3": c_obs.co_mean_ugm3,
        "uv_index_max": c_obs.uv_index_max,
        "trend_10d_direction": trend_dir,
        "trend_10d_delta": delta_10d,
    }

    return ScoredCityOutput(
        summary=city_summary,
        series_points=series_points,
        archive_row=archive_row,
    )
