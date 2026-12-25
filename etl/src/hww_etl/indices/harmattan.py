"""Module 1: West Africa / Sahel Harmattan Health Risk Index (`harmattan_v1`).

Transparent 0-100 composite atmospheric stress index combining:
1. Dust / PM Loading (35%): PM10, PM2.5, and mineral dust concentration (CAMS)
2. Aridity / Low RH (30%): Daily minimum and mean 2m RH, with sharp risk inflection <20% and <10%
3. Harmattan Wind Regime Persistence (20%): N/NE wind bearing (345-075 deg) x speed x 3-day rolling persistence
4. Diurnal Temperature Swing (15%): Daily T_max - T_min amplitude

When CAMS aerosol forecasts end (~day +5), days +6..+14 are scored with `data_coverage="met_only"`
using renormalized meteorological weights (46% RH, 31% Wind Persistence, 23% Diurnal Swing).
"""

from __future__ import annotations

from datetime import date
from typing import Any

from hww_etl.config import CityConfig, RegionConfig
from hww_etl.indices.common import (
    UNAVAILABLE_DETAIL,
    UNAVAILABLE_DRIVER,
    ScoredCityOutput,
    assemble_city_output,
    clamp,
    fill_calendar_gaps,
    piecewise_linear,
    tier_for_score,
    weighted_score,
)
from hww_etl.models import DailyObservation
from hww_etl.sources.gee_era5 import BaselineStore


def score_aridity_rh(rh_min: float | None, rh_mean: float | None) -> float | None:
    """Score 0-100 for low relative humidity with sharp meningitis-belt inflection below 20% and 10%."""
    if rh_min is None and rh_mean is None:
        return None
    min_knots = [(5.0, 100.0), (10.0, 88.0), (15.0, 72.0), (20.0, 56.0), (30.0, 32.0), (45.0, 12.0), (70.0, 0.0)]
    mean_knots = [(10.0, 100.0), (15.0, 85.0), (20.0, 68.0), (28.0, 44.0), (40.0, 20.0), (65.0, 0.0)]
    s_min = piecewise_linear(rh_min, min_knots) if rh_min is not None else 0.0
    s_mean = piecewise_linear(rh_mean, mean_knots) if rh_mean is not None else 0.0
    if rh_min is not None and rh_mean is not None:
        return round(clamp(0.60 * s_min + 0.40 * s_mean), 1)
    return round(clamp(s_min if rh_min is not None else s_mean), 1)


def score_dust_pm(
    pm10_mean: float | None,
    pm25_mean: float | None,
    dust_mean: float | None,
) -> float | None:
    """Score 0-100 for mineral dust / PM10 / PM2.5 loading. Returns None if no aerosol data."""
    components: list[tuple[float, float]] = []
    if pm10_mean is not None:
        s_pm10 = piecewise_linear(
            pm10_mean,
            [(0.0, 0.0), (45.0, 20.0), (100.0, 46.0), (150.0, 66.0), (250.0, 86.0), (350.0, 100.0)],
        )
        components.append((0.45, s_pm10))
    if dust_mean is not None:
        s_dust = piecewise_linear(
            dust_mean,
            [(0.0, 0.0), (40.0, 18.0), (100.0, 45.0), (200.0, 72.0), (320.0, 92.0), (420.0, 100.0)],
        )
        components.append((0.35, s_dust))
    if pm25_mean is not None:
        s_pm25 = piecewise_linear(
            pm25_mean,
            [(0.0, 0.0), (15.0, 18.0), (35.0, 45.0), (55.0, 68.0), (95.0, 88.0), (140.0, 100.0)],
        )
        components.append((0.20, s_pm25))
    if not components:
        return None
    total_w = sum(w for w, _ in components)
    return round(clamp(sum(w * s for w, s in components) / total_w), 1)


def score_diurnal_swing(swing_c: float | None) -> float | None:
    """Score 0-100 for diurnal temperature swing (cloudless dry Harmattan radiative cooling)."""
    if swing_c is None:
        return None
    return round(
        clamp(
            piecewise_linear(
                swing_c,
                [(6.0, 0.0), (10.0, 22.0), (13.0, 45.0), (16.0, 70.0), (19.0, 88.0), (22.0, 100.0)],
            )
        ),
        1,
    )


def score_wind_persistence(
    obs: DailyObservation,
    recent_window: list[DailyObservation],
) -> tuple[float | None, int]:
    """Score 0-100 for N/NE Harmattan wind regime strength + multi-day persistence."""
    if obs.harmattan_wind_hours is None or obs.wind_speed_mean_kmh is None:
        return None, 0
    hours = obs.harmattan_wind_hours
    speed = obs.wind_speed_mean_kmh

    hour_factor = clamp((hours / 20.0) * 100.0)
    speed_factor = piecewise_linear(speed, [(4.0, 0.0), (10.0, 25.0), (16.0, 58.0), (22.0, 82.0), (30.0, 100.0)])
    daily_wind = 0.60 * hour_factor + 0.40 * speed_factor

    consec = 0
    for item in reversed(recent_window):
        if (item.harmattan_wind_hours or 0) >= 10:
            consec += 1
        else:
            break

    persistence_mult = piecewise_linear(
        float(consec),
        [(0.0, 0.45), (1.0, 0.72), (2.0, 0.88), (3.0, 1.00), (5.0, 1.12), (7.0, 1.18)],
    )
    return round(clamp(daily_wind * persistence_mult), 1), consec


def _describe_drivers(
    obs: DailyObservation,
    sub_scores: dict[str, float | None],
    consec_days: int,
) -> tuple[str, list[str]]:
    ranked: list[tuple[float, str, str]] = []
    if sub_scores["aridity_rh"] is not None:
        rh_val = obs.rh_min_pct if obs.rh_min_pct is not None else obs.rh_mean_pct
        short = f"RH {round(rh_val)}%" if rh_val is not None else "Low RH"
        detail = (
            f"Dry air mass (min RH {rh_val:.0f}%, mean {obs.rh_mean_pct or 0:.0f}%)"
            if rh_val is not None
            else "Dry air mass"
        )
        ranked.append((float(sub_scores["aridity_rh"]), short, detail))

    if sub_scores["dust_pm"] is not None:
        dust_val = obs.dust_mean_ugm3
        pm10_val = obs.pm10_mean_ugm3
        if dust_val is not None and dust_val >= 150:
            short = f"Dust {round(dust_val)} µg/m³"
        elif pm10_val is not None:
            short = f"PM10 {round(pm10_val)} µg/m³"
        else:
            short = "Dust/PM Load"
        detail = (
            f"Aerosol loading (Dust {dust_val or 0:.0f} µg/m³, PM10 {pm10_val or 0:.0f} µg/m³, PM2.5 {obs.pm25_mean_ugm3 or 0:.0f} µg/m³)"
        )
        ranked.append((float(sub_scores["dust_pm"]), short, detail))

    if sub_scores["wind_persistence"] is not None:
        short = f"NE Wind ({consec_days}d)" if consec_days >= 2 else f"NE Wind {round(obs.wind_speed_mean_kmh or 0)} km/h"
        detail = (
            f"Harmattan N/NE wind ({obs.wind_speed_mean_kmh or 0:.0f} km/h, {obs.harmattan_wind_hours or 0}h/day, {consec_days}-day streak)"
        )
        ranked.append((float(sub_scores["wind_persistence"]), short, detail))

    if sub_scores["diurnal_swing"] is not None and obs.diurnal_swing_c is not None:
        short = f"ΔT {obs.diurnal_swing_c:.0f}°C"
        detail = f"Wide diurnal swing ({obs.diurnal_swing_c:.1f}°C: {obs.temp_min_c:.0f}°C to {obs.temp_max_c:.0f}°C)"
        ranked.append((float(sub_scores["diurnal_swing"]), short, detail))

    ranked.sort(key=lambda item: item[0], reverse=True)
    if not ranked:
        return "Low Atmospheric Stress", ["Ambient conditions within seasonal norms"]

    top_two = [item[1] for item in ranked[:2] if item[0] >= 30.0]
    primary = " + ".join(top_two) if top_two else f"{ranked[0][1]} (Mild)"
    drivers = [item[2] for item in ranked[:3] if item[0] >= 25.0] or [ranked[0][2]]
    return primary, drivers


def score_harmattan_city(
    region: RegionConfig,
    city: CityConfig,
    observations: list[DailyObservation],
    baselines: BaselineStore,
    reference_date: date,
    ensemble_exceedance: dict[str, Any] | None,
) -> ScoredCityOutput:
    """Score a city's full observed + forecast timeline under `harmattan_v1`."""
    thresholds = region.thresholds
    w_full = thresholds.get(
        "weights_full",
        {"dust_pm": 0.35, "aridity_rh": 0.30, "wind_persistence": 0.20, "diurnal_swing": 0.15},
    )
    w_met = thresholds.get(
        "weights_met_only",
        {"aridity_rh": 0.46, "wind_persistence": 0.31, "diurnal_swing": 0.23},
    )
    tiers_cfg = thresholds.get("tiers")

    sorted_obs = fill_calendar_gaps(observations, reference_date)
    scored_days: list[dict[str, Any]] = []

    for idx, obs in enumerate(sorted_obs):
        window = sorted_obs[max(0, idx - 6) : idx + 1]
        s_rh = score_aridity_rh(obs.rh_min_pct, obs.rh_mean_pct)
        s_dust = score_dust_pm(obs.pm10_mean_ugm3, obs.pm25_mean_ugm3, obs.dust_mean_ugm3)
        s_wind, consec_days = score_wind_persistence(obs, window)
        s_swing = score_diurnal_swing(obs.diurnal_swing_c)

        if s_dust is not None:
            coverage = "full"
            risk_score = weighted_score(
                [
                    (w_full["dust_pm"], s_dust),
                    (w_full["aridity_rh"], s_rh),
                    (w_full["wind_persistence"], s_wind),
                    (w_full["diurnal_swing"], s_swing),
                ]
            )
            components = [
                {"key": "dust_pm", "label": "Dust / PM Load", "weight_pct": round(w_full["dust_pm"] * 100), "score": s_dust},
                {"key": "aridity_rh", "label": "Aridity / Low RH", "weight_pct": round(w_full["aridity_rh"] * 100), "score": s_rh},
                {"key": "wind_persistence", "label": "NE Wind Persistence", "weight_pct": round(w_full["wind_persistence"] * 100), "score": s_wind},
                {"key": "diurnal_swing", "label": "Diurnal Temp Swing", "weight_pct": round(w_full["diurnal_swing"] * 100), "score": s_swing},
            ]
        else:
            coverage = "met_only"
            risk_score = weighted_score(
                [
                    (w_met["aridity_rh"], s_rh),
                    (w_met["wind_persistence"], s_wind),
                    (w_met["diurnal_swing"], s_swing),
                ]
            )
            components = [
                {"key": "dust_pm", "label": "Dust / PM Load", "weight_pct": 0, "score": None},
                {"key": "aridity_rh", "label": "Aridity / Low RH", "weight_pct": round(w_met["aridity_rh"] * 100), "score": s_rh},
                {"key": "wind_persistence", "label": "NE Wind Persistence", "weight_pct": round(w_met["wind_persistence"] * 100), "score": s_wind},
                {"key": "diurnal_swing", "label": "Diurnal Temp Swing", "weight_pct": round(w_met["diurnal_swing"] * 100), "score": s_swing},
            ]

        if risk_score is None:
            coverage = "unavailable"
        tier = tier_for_score(risk_score, tiers_cfg) if risk_score is not None else None
        dt = date.fromisoformat(obs.date)
        clim = baselines.for_date(city.slug, dt)

        sub_scores = {
            "dust_pm": s_dust,
            "aridity_rh": s_rh,
            "wind_persistence": s_wind,
            "diurnal_swing": s_swing,
        }
        if risk_score is None:
            primary_driver, drivers = UNAVAILABLE_DRIVER, [UNAVAILABLE_DETAIL]
        else:
            primary_driver, drivers = _describe_drivers(obs, sub_scores, consec_days)

        scored_days.append(
            {
                "obs": obs,
                "dt": dt,
                "clim": clim,
                "risk_score": risk_score,
                "tier": tier,
                "data_coverage": coverage,
                "sub_scores": sub_scores,
                "components": components,
                "consec_days": consec_days,
                "streak_days": consec_days,
                "primary_driver": primary_driver,
                "drivers": drivers,
            }
        )

    return assemble_city_output(
        region=region,
        city=city,
        scored_days=scored_days,
        baselines=baselines,
        reference_date=reference_date,
        ensemble_exceedance=ensemble_exceedance,
    )
