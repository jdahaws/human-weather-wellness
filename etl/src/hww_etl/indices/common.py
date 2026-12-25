"""Shared scoring utilities, Stull (2011) wet-bulb physics, and payload builders."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from hww_etl.config import CityConfig, RegionConfig
from hww_etl.models import DailyObservation
from hww_etl.sources.era5_baselines import (
    BaselineStore,
    compare_to_normal,
    normal_text,
    zscore,
)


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


UNAVAILABLE_DRIVER = "Data unavailable"
UNAVAILABLE_DETAIL = "Required weather inputs are missing for this day, so no score is published"

# How old the latest scored day may be and still be shown (flagged `stale`) as current conditions
MAX_STALE_DAYS = 2
# Fewest comparable forecast days needed to publish a trend
MIN_TREND_DAYS = 3


def fill_calendar_gaps(observations: list[DailyObservation], reference_date: date) -> list[DailyObservation]:
    """Return one record per calendar day, sorted, always including `reference_date`.

    Missing days become empty records so rolling windows and streaks span real days.
    """
    by_date = {date.fromisoformat(o.date): o for o in observations}
    start = min([*by_date, reference_date])
    end = max([*by_date, reference_date])
    out: list[DailyObservation] = []
    for offset in range((end - start).days + 1):
        dt = start + timedelta(days=offset)
        kind = "observed" if dt <= reference_date else "forecast"
        out.append(by_date.get(dt) or DailyObservation(date=dt.isoformat(), kind=kind))
    return out


def weighted_score(parts: list[tuple[float, float | None]]) -> float | None:
    """Weighted 0-100 composite, or None if any input is missing (missing never means low risk)."""
    if any(score is None for _, score in parts):
        return None
    return round(clamp(sum(w * s for w, s in parts if s is not None)), 1)


def build_trend(
    current_day: dict[str, Any],
    outlook_days: list[dict[str, Any]],
    reference_date: date,
) -> dict[str, Any] | None:
    """Compare today with upcoming days scored by the same formula as today.

    `full` and `met_only` scores use different weights, so mixing them would create false trends.
    """
    if current_day["risk_score"] is None or current_day["dt"] != reference_date:
        return None
    window = [
        d
        for d in outlook_days[:10]
        if d["risk_score"] is not None and d["data_coverage"] == current_day["data_coverage"]
    ]
    if len(window) < MIN_TREND_DAYS:
        return None

    def comparable(d: dict[str, Any]) -> float:
        return float(d.get("trend_score", d["risk_score"]))

    delta = round(sum(comparable(d) for d in window) / len(window) - comparable(current_day), 1)
    peak = max(window, key=lambda d: d["risk_score"])
    return {
        "direction": "rising" if delta >= 3.5 else "falling" if delta <= -3.5 else "steady",
        "delta_points": delta,
        "days_compared": len(window),
        "peak_score": peak["risk_score"],
        "peak_date": peak["obs"].date,
    }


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
) -> ScoredCityOutput:
    """Assemble standardized summary, 90-day series, and flat CSV archive row for any region."""
    past_days = [d for d in scored_days if d["dt"] <= reference_date]
    recent_scored = [
        d
        for d in past_days
        if d["risk_score"] is not None and (reference_date - d["dt"]).days <= MAX_STALE_DAYS
    ]
    current_day = recent_scored[-1] if recent_scored else past_days[-1]
    if current_day["risk_score"] is None:
        data_status = "unavailable"
    elif current_day["dt"] < reference_date:
        data_status = "stale"
    else:
        data_status = "ok"

    outlook_days = [d for d in scored_days if d["dt"] > reference_date][:14]
    outlook_payload = [
        {
            "date": d["obs"].date,
            "day_offset": (d["dt"] - reference_date).days,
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

    trend = build_trend(current_day, outlook_days, reference_date)

    c_obs: DailyObservation = current_day["obs"]
    c_clim = current_day["clim"]
    temp_mean = c_obs.effective_temp_mean_c
    has_score = current_day["risk_score"] is not None
    streak_days = current_day.get("streak_days", 0) if has_score else None
    versus_normal = compare_to_normal(temp_mean, c_obs.rh_mean_pct, c_clim)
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
            "data_status": data_status,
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
                "consecutive_harmattan_days": current_day.get("consec_days") if has_score else None,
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
        "trend_10d": trend,
        "climatology_anomaly": {
            "baseline_period": baselines.period if baselines.is_measured else None,
            "rh_zscore": zscore(c_obs.rh_mean_pct, c_clim.rh_mean, c_clim.rh_std),
            "temp_zscore": zscore(temp_mean, c_clim.temp_mean, c_clim.temp_std),
            "wind_zscore": zscore(c_obs.wind_speed_mean_kmh, c_clim.wind_mean, c_clim.wind_std),
            "risk_p50_baseline": c_clim.risk_p50,
            "risk_p90_baseline": c_clim.risk_p90,
            **versus_normal,
            "text": normal_text(
                f"{city.name}, {city.country}", current_day["dt"], temp_mean, c_obs.rh_mean_pct, versus_normal
            ),
        },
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
            **compare_to_normal(d["obs"].effective_temp_mean_c, d["obs"].rh_mean_pct, d["clim"]),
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
        "trend_10d_direction": trend["direction"] if trend else None,
        "trend_10d_delta": trend["delta_points"] if trend else None,
    }

    return ScoredCityOutput(
        summary=city_summary,
        series_points=series_points,
        archive_row=archive_row,
    )
