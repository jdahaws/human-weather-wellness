"""Module 2: South Asia Wet-Bulb Heat Stress Index (`wet_bulb_v1`).

Transparent 0-100 composite physiological humid-heat stress index combining:
1. Peak Stull Wet-Bulb Temperature (40%): Daily max Tw (24°C mild, 27°C high, 30.5°C+ extreme)
2. Overnight Recovery Deficit (25%): Daily T_min tropical-night threshold (>24°C / 27°C / 30°C)
3. Multi-Day Heat Persistence (20%): Rolling streak of days with Tw >= 26.5°C or T_max >= 39°C
4. Peak Thermal & Solar Load (15%): Daily T_max (34–48°C) + UV radiative load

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
    stull_wet_bulb_c,
    tier_for_score,
    weighted_score,
)
from hww_etl.models import DailyObservation
from hww_etl.sources.gee_era5 import BaselineStore


def _effective_tw_max(obs: DailyObservation) -> float | None:
    if obs.wet_bulb_max_c is not None:
        return obs.wet_bulb_max_c
    if obs.temp_max_c is not None and obs.rh_mean_pct is not None:
        return stull_wet_bulb_c(obs.temp_max_c, obs.rh_mean_pct)
    return None


def score_wet_bulb_peak(tw_max: float | None) -> float | None:
    if tw_max is None:
        return None
    return round(
        clamp(
            piecewise_linear(
                tw_max,
                [(16.0, 0.0), (22.0, 22.0), (25.0, 45.0), (27.5, 68.0), (29.5, 86.0), (31.5, 100.0)],
            )
        ),
        1,
    )


def score_overnight_recovery(temp_min_c: float | None) -> float | None:
    if temp_min_c is None:
        return None
    return round(
        clamp(
            piecewise_linear(
                temp_min_c,
                [(16.0, 0.0), (21.0, 18.0), (24.5, 42.0), (27.0, 68.0), (29.5, 88.0), (32.0, 100.0)],
            )
        ),
        1,
    )


def score_thermal_solar(temp_max_c: float | None, uv_max: float | None) -> float | None:
    if temp_max_c is None:
        return None
    s_tmax = piecewise_linear(
        temp_max_c,
        [(24.0, 0.0), (31.0, 22.0), (36.0, 48.0), (40.0, 72.0), (44.0, 90.0), (48.0, 100.0)],
    )
    if uv_max is not None:
        s_uv = piecewise_linear(uv_max, [(3.0, 0.0), (6.0, 35.0), (8.5, 68.0), (11.0, 100.0)])
        return round(clamp(0.75 * s_tmax + 0.25 * s_uv), 1)
    return round(clamp(s_tmax), 1)


def score_heat_persistence(
    obs: DailyObservation,
    recent_window: list[DailyObservation],
) -> tuple[float | None, int]:
    tw_now = _effective_tw_max(obs)
    if tw_now is None:
        return None, 0
    streak = 0
    for item in reversed(recent_window):
        tw = _effective_tw_max(item) or 0.0
        tmax = item.temp_max_c or 0.0
        if tw >= 26.5 or tmax >= 39.0:
            streak += 1
        else:
            break

    base = piecewise_linear(tw_now, [(18.0, 5.0), (24.0, 32.0), (27.0, 62.0), (30.0, 88.0), (32.0, 100.0)])
    mult = piecewise_linear(float(streak), [(0.0, 0.40), (1.0, 0.68), (2.0, 0.85), (3.0, 1.00), (5.0, 1.15), (7.0, 1.22)])
    return round(clamp(base * mult), 1), streak


def _describe_drivers(
    obs: DailyObservation,
    tw_max: float | None,
    sub_scores: dict[str, float | None],
    streak: int,
) -> tuple[str, list[str]]:
    ranked: list[tuple[float, str, str]] = []
    if sub_scores["wet_bulb_peak"] is not None and tw_max is not None:
        ranked.append(
            (
                float(sub_scores["wet_bulb_peak"]),
                f"Tw {tw_max:.1f}°C",
                f"Peak Stull wet-bulb {tw_max:.1f}°C (mean {obs.wet_bulb_mean_c or tw_max - 2.0:.1f}°C, RH {obs.rh_mean_pct or 0:.0f}%)",
            )
        )
    if sub_scores["overnight_recovery"] is not None and obs.temp_min_c is not None:
        ranked.append(
            (
                float(sub_scores["overnight_recovery"]),
                f"Night {obs.temp_min_c:.0f}°C",
                f"Overnight minimum {obs.temp_min_c:.1f}°C limiting nocturnal heat recovery",
            )
        )
    if sub_scores["heat_persistence"] is not None:
        ranked.append(
            (
                float(sub_scores["heat_persistence"]),
                f"Heat Streak ({streak}d)" if streak >= 2 else "Sustained Heat",
                f"{streak} consecutive high-heat days (Tw ≥ 26.5°C or Tmax ≥ 39°C)",
            )
        )
    if sub_scores["thermal_solar_load"] is not None and obs.temp_max_c is not None:
        ranked.append(
            (
                float(sub_scores["thermal_solar_load"]),
                f"Tmax {obs.temp_max_c:.0f}°C",
                f"Daytime peak {obs.temp_max_c:.1f}°C (UV max {obs.uv_index_max or 0:.1f})",
            )
        )

    ranked.sort(key=lambda item: item[0], reverse=True)
    if not ranked:
        return "Mild Thermal Load", ["Temperatures well below wet-bulb thresholds"]
    top_two = [item[1] for item in ranked[:2] if item[0] >= 30.0]
    primary = " + ".join(top_two) if top_two else f"{ranked[0][1]} (Mild)"
    drivers = [item[2] for item in ranked[:3] if item[0] >= 25.0] or [ranked[0][2]]
    return primary, drivers


def score_wet_bulb_city(
    region: RegionConfig,
    city: CityConfig,
    observations: list[DailyObservation],
    baselines: BaselineStore,
    reference_date: date,
    ensemble_exceedance: dict[str, Any] | None,
) -> ScoredCityOutput:
    """Score a city's full observed + forecast timeline under `wet_bulb_v1`."""
    w = region.thresholds.get(
        "weights_full",
        {"wet_bulb_peak": 0.40, "overnight_recovery": 0.25, "heat_persistence": 0.20, "thermal_solar_load": 0.15},
    )
    tiers_cfg = region.thresholds.get("tiers")

    sorted_obs = fill_calendar_gaps(observations, reference_date)
    scored_days: list[dict[str, Any]] = []

    for idx, obs in enumerate(sorted_obs):
        window = sorted_obs[max(0, idx - 6) : idx + 1]
        tw_max = _effective_tw_max(obs)
        if obs.wet_bulb_max_c is None and tw_max is not None:
            obs.wet_bulb_max_c = tw_max

        s_tw = score_wet_bulb_peak(tw_max)
        s_night = score_overnight_recovery(obs.temp_min_c)
        s_persist, streak = score_heat_persistence(obs, window)
        s_solar = score_thermal_solar(obs.temp_max_c, obs.uv_index_max)

        def composite(solar: float | None) -> float | None:
            return weighted_score(
                [
                    (w["wet_bulb_peak"], s_tw),
                    (w["overnight_recovery"], s_night),
                    (w["heat_persistence"], s_persist),
                    (w["thermal_solar_load"], solar),
                ]
            )

        risk_score = composite(s_solar)
        # UV forecasts end before temperature forecasts, so trends compare scores without UV
        trend_score = composite(score_thermal_solar(obs.temp_max_c, None))
        tier = tier_for_score(risk_score, tiers_cfg) if risk_score is not None else None
        dt = date.fromisoformat(obs.date)
        clim = baselines.for_date(city.slug, dt)

        sub_scores: dict[str, float | None] = {
            "wet_bulb_peak": s_tw,
            "overnight_recovery": s_night,
            "heat_persistence": s_persist,
            "thermal_solar_load": s_solar,
        }
        components = [
            {"key": "wet_bulb_peak", "label": "Peak Wet-Bulb (Tw)", "weight_pct": round(w["wet_bulb_peak"] * 100), "score": s_tw},
            {"key": "overnight_recovery", "label": "Overnight Recovery Deficit", "weight_pct": round(w["overnight_recovery"] * 100), "score": s_night},
            {"key": "heat_persistence", "label": "Multi-Day Heat Persistence", "weight_pct": round(w["heat_persistence"] * 100), "score": s_persist},
            {"key": "thermal_solar_load", "label": "Peak Thermal / UV Load", "weight_pct": round(w["thermal_solar_load"] * 100), "score": s_solar},
        ]
        if risk_score is None:
            primary_driver, drivers = UNAVAILABLE_DRIVER, [UNAVAILABLE_DETAIL]
        else:
            primary_driver, drivers = _describe_drivers(obs, tw_max, sub_scores, streak)

        scored_days.append(
            {
                "obs": obs,
                "dt": dt,
                "clim": clim,
                "risk_score": risk_score,
                "tier": tier,
                "data_coverage": "full" if risk_score is not None else "unavailable",
                "trend_score": trend_score,
                "sub_scores": sub_scores,
                "components": components,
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
