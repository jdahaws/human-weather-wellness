"""Module 3: Tropical Arbovirus Climate Suitability Windows (`arbovirus_v1`).

Transparent 0-100 composite meteorological suitability index (NOT clinical case counts) combining:
1. Aedes Thermal Suitability (35%): Unimodal Mordecai et al. (2017) curve peaking ~28.5°C (optimal 25–32°C)
2. 14-Day Lagged Rainfall (30%): Cumulative 14d rain creating standing breeding pools (optimal 40–190mm; penalizes drought & washout)
3. Ambient Vector Humidity (20%): Daily mean RH supporting adult mosquito survival (peaks >75–85%)
4. Multi-Day Window Persistence (15%): Consecutive days in optimal thermal + humid band (extrinsic incubation window)

All inputs are meteorological (14-day full coverage).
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


def score_thermal_suitability(temp_mean_c: float | None) -> float | None:
    """Unimodal Aedes aegypti thermal transmission suitability curve (peaks near 28.5°C)."""
    if temp_mean_c is None:
        return None
    return round(
        clamp(
            piecewise_linear(
                temp_mean_c,
                [
                    (15.0, 0.0),
                    (19.0, 18.0),
                    (22.5, 48.0),
                    (25.5, 82.0),
                    (28.5, 100.0),
                    (31.5, 84.0),
                    (34.5, 42.0),
                    (38.0, 0.0),
                ],
            )
        ),
        1,
    )


def sum_precip_14d(window: list[DailyObservation]) -> float | None:
    """14-day rain total, or None unless all 14 days are known (a partial total understates rain)."""
    values = [item.precip_sum_mm for item in window if item.precip_sum_mm is not None]
    return round(sum(values), 1) if len(values) == 14 else None


def score_lagged_rainfall(precip_14d_mm: float | None) -> float | None:
    """Score 14-day cumulative precipitation for breeding habitat (penalizing drought & torrential washout)."""
    if precip_14d_mm is None:
        return None
    return round(
        clamp(
            piecewise_linear(
                precip_14d_mm,
                [
                    (0.0, 4.0),
                    (15.0, 26.0),
                    (40.0, 68.0),
                    (90.0, 96.0),
                    (160.0, 100.0),
                    (240.0, 76.0),
                    (360.0, 42.0),
                    (500.0, 20.0),
                ],
            )
        ),
        1,
    )


def score_vector_humidity(rh_mean_pct: float | None) -> float | None:
    if rh_mean_pct is None:
        return None
    return round(
        clamp(
            piecewise_linear(
                rh_mean_pct,
                [(35.0, 0.0), (50.0, 20.0), (62.0, 48.0), (74.0, 78.0), (84.0, 96.0), (92.0, 100.0)],
            )
        ),
        1,
    )


def score_window_persistence(recent_14d: list[DailyObservation]) -> tuple[float, int]:
    streak = 0
    for item in reversed(recent_14d):
        t_mean = item.effective_temp_mean_c or 0.0
        rh = item.rh_mean_pct or 0.0
        if 23.0 <= t_mean <= 33.0 and rh >= 64.0:
            streak += 1
        else:
            break
    score = piecewise_linear(
        float(streak),
        [(0.0, 5.0), (2.0, 28.0), (5.0, 58.0), (8.0, 82.0), (12.0, 100.0)],
    )
    return round(clamp(score), 1), streak


def _describe_temp(t_mean: float) -> str:
    if t_mean < 25.0:
        fit = "below the optimal Aedes band (25–32°C)"
    elif t_mean > 32.0:
        fit = "above the optimal Aedes band (25–32°C)"
    else:
        fit = "within the optimal Aedes band (25–32°C)"
    return f"Mean temperature {t_mean:.1f}°C, {fit}"


def _describe_rain(precip_14d: float) -> str:
    if precip_14d < 40.0:
        fit = "below the 40–190 mm range that best sustains breeding pools"
    elif precip_14d > 190.0:
        fit = "above the 40–190 mm range, where washout can flush breeding pools"
    else:
        fit = "within the 40–190 mm range that best sustains breeding pools"
    return f"14-day rainfall {precip_14d:.0f} mm, {fit}"


def _describe_humidity(rh_mean: float) -> str:
    fit = "favoring" if rh_mean >= 64.0 else "drier than ideal for"
    return f"Mean relative humidity {rh_mean:.0f}%, {fit} adult mosquito survival"


def _describe_drivers(
    obs: DailyObservation,
    precip_14d: float | None,
    sub_scores: dict[str, float | None],
    streak: int,
) -> tuple[str, list[str]]:
    t_mean = obs.effective_temp_mean_c
    ranked: list[tuple[float, str, str]] = []
    if sub_scores["thermal_suitability"] is not None and t_mean is not None:
        ranked.append(
            (
                float(sub_scores["thermal_suitability"]),
                f"Temp {t_mean:.1f}°C",
                _describe_temp(t_mean),
            )
        )
    if sub_scores["lagged_rainfall"] is not None and precip_14d is not None:
        ranked.append(
            (
                float(sub_scores["lagged_rainfall"]),
                f"14d Rain {precip_14d:.0f}mm",
                _describe_rain(precip_14d),
            )
        )
    if sub_scores["vector_humidity"] is not None and obs.rh_mean_pct is not None:
        ranked.append(
            (
                float(sub_scores["vector_humidity"]),
                f"RH {obs.rh_mean_pct:.0f}%",
                _describe_humidity(obs.rh_mean_pct),
            )
        )
    if sub_scores["window_persistence"] is not None:
        ranked.append(
            (
                float(sub_scores["window_persistence"]),
                f"Window ({streak}d)" if streak >= 3 else "Short Window",
                f"{streak} consecutive warm-humid suitability days",
            )
        )

    ranked.sort(key=lambda item: item[0], reverse=True)
    if not ranked:
        return "Low Climate Suitability", ["Outside optimal vector thermal-moisture window"]
    top_two = [item[1] for item in ranked[:2] if item[0] >= 35.0]
    primary = " + ".join(top_two) if top_two else f"{ranked[0][1]} (Cool/Dry)"
    drivers = [item[2] for item in ranked[:3] if item[0] >= 25.0] or [ranked[0][2]]
    return primary, drivers


def score_arbovirus_city(
    region: RegionConfig,
    city: CityConfig,
    observations: list[DailyObservation],
    baselines: BaselineStore,
    reference_date: date,
    ensemble_exceedance: dict[str, Any] | None,
) -> ScoredCityOutput:
    """Score a city's full observed + forecast timeline under `arbovirus_v1`."""
    w = region.thresholds.get(
        "weights_full",
        {"thermal_suitability": 0.35, "lagged_rainfall": 0.30, "vector_humidity": 0.20, "window_persistence": 0.15},
    )
    tiers_cfg = region.thresholds.get("tiers")

    sorted_obs = fill_calendar_gaps(observations, reference_date)
    scored_days: list[dict[str, Any]] = []

    for idx, obs in enumerate(sorted_obs):
        window_14 = sorted_obs[max(0, idx - 13) : idx + 1]
        precip_14d = sum_precip_14d(window_14)

        s_therm = score_thermal_suitability(obs.effective_temp_mean_c)
        s_rain = score_lagged_rainfall(precip_14d)
        s_rh = score_vector_humidity(obs.rh_mean_pct)
        s_persist, streak = score_window_persistence(window_14)

        risk_score = weighted_score(
            [
                (w["thermal_suitability"], s_therm),
                (w["lagged_rainfall"], s_rain),
                (w["vector_humidity"], s_rh),
                (w["window_persistence"], s_persist),
            ]
        )
        tier = tier_for_score(risk_score, tiers_cfg) if risk_score is not None else None
        dt = date.fromisoformat(obs.date)
        clim = baselines.for_date(city.slug, dt)

        sub_scores: dict[str, float | None] = {
            "thermal_suitability": s_therm,
            "lagged_rainfall": s_rain,
            "vector_humidity": s_rh,
            "window_persistence": s_persist,
        }
        components = [
            {"key": "thermal_suitability", "label": "Aedes Thermal Curve", "weight_pct": round(w["thermal_suitability"] * 100), "score": s_therm},
            {"key": "lagged_rainfall", "label": "14d Lagged Rainfall", "weight_pct": round(w["lagged_rainfall"] * 100), "score": s_rain},
            {"key": "vector_humidity", "label": "Vector Humidity (RH)", "weight_pct": round(w["vector_humidity"] * 100), "score": s_rh},
            {"key": "window_persistence", "label": "Window Persistence", "weight_pct": round(w["window_persistence"] * 100), "score": s_persist},
        ]
        if risk_score is None:
            primary_driver, drivers = UNAVAILABLE_DRIVER, [UNAVAILABLE_DETAIL]
        else:
            primary_driver, drivers = _describe_drivers(obs, precip_14d, sub_scores, streak)

        scored_days.append(
            {
                "obs": obs,
                "dt": dt,
                "clim": clim,
                "risk_score": risk_score,
                "tier": tier,
                "data_coverage": "full" if risk_score is not None else "unavailable",
                "sub_scores": sub_scores,
                "components": components,
                "precip_14d_mm": precip_14d,
                "streak_days": streak,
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
