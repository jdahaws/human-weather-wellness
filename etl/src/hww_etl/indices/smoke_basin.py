"""Module 4: Urban Smoke & Thermal Inversion Basins (`smoke_basin_v1`).

Transparent 0-100 composite biomass smoke & boundary-layer trapping index combining:
1. Fine PM2.5 & CO Smoke Load (45%): CAMS PM2.5 (WHO 24h 15 µg/m³, high >55, extreme >120) + Carbon Monoxide burning tracer
2. Valley Air Stagnation (25%): Calm 10m wind speeds (<8 km/h) x multi-day stagnation streak
3. Nocturnal Inversion Trap (15%): Clear-sky radiative cooling (wide diurnal swing under low wind)
4. Dry Washout Deficit (15%): Consecutive dry days without rain scavenging (<2 mm/day)

Like Sahel, CAMS aerosol forecasts cover Days +1..+5 (`full`); Days +6..+14 use renormalized
meteorological trapping weights (`met_only`: 46% Stagnation, 27% Inversion Trap, 27% Dry Deficit).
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


def score_fine_pm_smoke(pm25_mean: float | None, co_mean: float | None) -> float | None:
    # CO is only a supporting tracer: without PM2.5 there is no smoke score (day becomes met_only)
    if pm25_mean is None:
        return None
    s_pm25 = piecewise_linear(
        pm25_mean,
        [(0.0, 0.0), (15.0, 18.0), (35.0, 44.0), (55.0, 66.0), (95.0, 86.0), (145.0, 100.0)],
    )
    parts: list[tuple[float, float]] = [(0.75, s_pm25)]
    if co_mean is not None:
        s_co = piecewise_linear(
            co_mean,
            [(150.0, 0.0), (350.0, 24.0), (650.0, 56.0), (1000.0, 82.0), (1500.0, 1000.0 / 10.0)],
        )
        parts.append((0.25, s_co))
    total_w = sum(w for w, _ in parts)
    return round(clamp(sum(w * s for w, s in parts) / total_w), 1)


def score_air_stagnation(
    obs: DailyObservation,
    recent_window: list[DailyObservation],
) -> tuple[float | None, int]:
    wind = obs.wind_speed_mean_kmh
    if wind is None:
        return None, 0
    base = piecewise_linear(wind, [(2.0, 100.0), (4.5, 84.0), (7.0, 62.0), (10.5, 34.0), (16.0, 8.0), (24.0, 0.0)])
    streak = 0
    for item in reversed(recent_window):
        if item.wind_speed_mean_kmh is not None and item.wind_speed_mean_kmh <= 8.0:
            streak += 1
        else:
            break
    mult = piecewise_linear(float(streak), [(0.0, 0.55), (1.0, 0.78), (2.0, 0.92), (3.0, 1.00), (5.0, 1.12), (7.0, 1.18)])
    return round(clamp(base * mult), 1), streak


def score_inversion_trap(obs: DailyObservation) -> float | None:
    swing = obs.diurnal_swing_c
    wind = obs.wind_speed_mean_kmh
    if swing is None or wind is None:
        return None
    swing_s = piecewise_linear(swing, [(5.0, 0.0), (9.0, 28.0), (13.0, 62.0), (17.0, 88.0), (20.0, 100.0)])
    # Calm nights strengthen thermal inversions; strong winds break them up
    calm_factor = piecewise_linear(wind, [(3.0, 1.12), (7.0, 1.00), (12.0, 0.72), (20.0, 0.35)])
    return round(clamp(swing_s * calm_factor), 1)


def score_dry_no_washout(recent_10d: list[DailyObservation]) -> tuple[float | None, int]:
    if recent_10d[-1].precip_sum_mm is None:
        return None, 0
    dry_streak = 0
    for item in reversed(recent_10d):
        if item.precip_sum_mm is not None and item.precip_sum_mm < 2.0:
            dry_streak += 1
        else:
            break
    score = piecewise_linear(
        float(dry_streak),
        [(0.0, 0.0), (1.0, 18.0), (3.0, 48.0), (6.0, 78.0), (10.0, 100.0)],
    )
    return round(clamp(score), 1), dry_streak


def _describe_drivers(
    obs: DailyObservation,
    sub_scores: dict[str, float | None],
    stag_streak: int,
    dry_streak: int,
) -> tuple[str, list[str]]:
    ranked: list[tuple[float, str, str]] = []
    if sub_scores["fine_pm_smoke"] is not None:
        pm25 = obs.pm25_mean_ugm3
        co = obs.co_mean_ugm3
        short = f"PM2.5 {round(pm25)} µg/m³" if pm25 is not None else "Smoke Plume"
        detail = f"Fine smoke load (PM2.5 {pm25 or 0:.0f} µg/m³, CO {co or 0:.0f} µg/m³)"
        ranked.append((float(sub_scores["fine_pm_smoke"]), short, detail))

    if sub_scores["air_stagnation"] is not None:
        short = f"Calm Trap ({stag_streak}d)" if stag_streak >= 2 else f"Wind {obs.wind_speed_mean_kmh or 0:.0f} km/h"
        detail = f"Weak basin ventilation ({obs.wind_speed_mean_kmh or 0:.1f} km/h mean wind, {stag_streak}-day stagnation streak)"
        ranked.append((float(sub_scores["air_stagnation"]), short, detail))

    if sub_scores["inversion_trap"] is not None and obs.diurnal_swing_c is not None:
        short = f"Inversion ΔT {obs.diurnal_swing_c:.0f}°C"
        detail = f"Clear-sky nocturnal inversion potential ({obs.diurnal_swing_c:.1f}°C swing)"
        ranked.append((float(sub_scores["inversion_trap"]), short, detail))

    if sub_scores["dry_no_washout"] is not None:
        short = f"Dry {dry_streak}d"
        detail = f"{dry_streak} consecutive dry days without rain washout"
        ranked.append((float(sub_scores["dry_no_washout"]), short, detail))

    ranked.sort(key=lambda item: item[0], reverse=True)
    if not ranked:
        return "Clean Ventilated Air", ["Good dispersion and low particulate load"]
    top_two = [item[1] for item in ranked[:2] if item[0] >= 35.0]
    primary = " + ".join(top_two) if top_two else f"{ranked[0][1]} (Mild)"
    drivers = [item[2] for item in ranked[:3] if item[0] >= 25.0] or [ranked[0][2]]
    return primary, drivers


def score_smoke_basin_city(
    region: RegionConfig,
    city: CityConfig,
    observations: list[DailyObservation],
    baselines: BaselineStore,
    reference_date: date,
    ensemble_exceedance: dict[str, Any] | None,
) -> ScoredCityOutput:
    """Score a city's full observed + forecast timeline under `smoke_basin_v1`."""
    w_full = region.thresholds.get(
        "weights_full",
        {"fine_pm_smoke": 0.45, "air_stagnation": 0.25, "inversion_trap": 0.15, "dry_no_washout": 0.15},
    )
    w_met = region.thresholds.get(
        "weights_met_only",
        {"air_stagnation": 0.46, "inversion_trap": 0.27, "dry_no_washout": 0.27},
    )
    tiers_cfg = region.thresholds.get("tiers")

    sorted_obs = fill_calendar_gaps(observations, reference_date)
    scored_days: list[dict[str, Any]] = []

    for idx, obs in enumerate(sorted_obs):
        win7 = sorted_obs[max(0, idx - 6) : idx + 1]
        win10 = sorted_obs[max(0, idx - 9) : idx + 1]

        s_smoke = score_fine_pm_smoke(obs.pm25_mean_ugm3, obs.co_mean_ugm3)
        s_stag, stag_streak = score_air_stagnation(obs, win7)
        s_inv = score_inversion_trap(obs)
        s_dry, dry_streak = score_dry_no_washout(win10)

        if s_smoke is not None:
            coverage = "full"
            risk_score = weighted_score(
                [
                    (w_full["fine_pm_smoke"], s_smoke),
                    (w_full["air_stagnation"], s_stag),
                    (w_full["inversion_trap"], s_inv),
                    (w_full["dry_no_washout"], s_dry),
                ]
            )
            components = [
                {"key": "fine_pm_smoke", "label": "Fine PM2.5 & CO Smoke", "weight_pct": round(w_full["fine_pm_smoke"] * 100), "score": s_smoke},
                {"key": "air_stagnation", "label": "Valley Air Stagnation", "weight_pct": round(w_full["air_stagnation"] * 100), "score": s_stag},
                {"key": "inversion_trap", "label": "Nocturnal Inversion Trap", "weight_pct": round(w_full["inversion_trap"] * 100), "score": s_inv},
                {"key": "dry_no_washout", "label": "Dry Washout Deficit", "weight_pct": round(w_full["dry_no_washout"] * 100), "score": s_dry},
            ]
        else:
            coverage = "met_only"
            risk_score = weighted_score(
                [
                    (w_met["air_stagnation"], s_stag),
                    (w_met["inversion_trap"], s_inv),
                    (w_met["dry_no_washout"], s_dry),
                ]
            )
            components = [
                {"key": "fine_pm_smoke", "label": "Fine PM2.5 & CO Smoke", "weight_pct": 0, "score": None},
                {"key": "air_stagnation", "label": "Valley Air Stagnation", "weight_pct": round(w_met["air_stagnation"] * 100), "score": s_stag},
                {"key": "inversion_trap", "label": "Nocturnal Inversion Trap", "weight_pct": round(w_met["inversion_trap"] * 100), "score": s_inv},
                {"key": "dry_no_washout", "label": "Dry Washout Deficit", "weight_pct": round(w_met["dry_no_washout"] * 100), "score": s_dry},
            ]

        if risk_score is None:
            coverage = "unavailable"
        tier = tier_for_score(risk_score, tiers_cfg) if risk_score is not None else None
        dt = date.fromisoformat(obs.date)
        clim = baselines.for_date(city.slug, dt)

        sub_scores: dict[str, float | None] = {
            "fine_pm_smoke": s_smoke,
            "air_stagnation": s_stag,
            "inversion_trap": s_inv,
            "dry_no_washout": s_dry,
        }
        if risk_score is None:
            primary_driver, drivers = UNAVAILABLE_DRIVER, [UNAVAILABLE_DETAIL]
        else:
            primary_driver, drivers = _describe_drivers(obs, sub_scores, stag_streak, dry_streak)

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
                "streak_days": stag_streak,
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
