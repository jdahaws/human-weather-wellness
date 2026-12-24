"""Deterministic, physically realistic mock data generators for all 4 active climate-health modules.

Each region produces 76 observed days + 14 forecast days per city:
- `harmattan_v1` & `smoke_basin_v1` cut off CAMS aerosols after forecast Day +5 (`met_only` days 6–14).
- `wet_bulb_v1` & `arbovirus_v1` are 100% meteorological (`full` across all 14 forecast days).
"""

from __future__ import annotations

import math
from datetime import date, timedelta

from hww_etl.config import CityConfig, RegionConfig
from hww_etl.indices.common import stull_wet_bulb_c
from hww_etl.models import DailyObservation

# Module 1: Sahel Harmattan East-to-West gradient
_SAHEL_PROFILES: dict[str, dict[str, float]] = {
    "ndjamena":    {"rh_base": 15.0, "dust_base": 265.0, "pm10_base": 245.0, "pm25_base": 74.0, "wind_base": 21.5, "bearing_base": 38.0, "swing_base": 17.8, "surge_amp": 0.95, "phase": 0.4, "trend_slope": 0.015},
    "niamey":      {"rh_base": 17.5, "dust_base": 215.0, "pm10_base": 200.0, "pm25_base": 62.0, "wind_base": 18.8, "bearing_base": 44.0, "swing_base": 16.6, "surge_amp": 0.85, "phase": 1.1, "trend_slope": 0.022},
    "kano":        {"rh_base": 22.0, "dust_base": 155.0, "pm10_base": 148.0, "pm25_base": 46.0, "wind_base": 15.5, "bearing_base": 48.0, "swing_base": 15.2, "surge_amp": 0.65, "phase": 1.9, "trend_slope": -0.005},
    "ouagadougou": {"rh_base": 30.0, "dust_base": 92.0,  "pm10_base": 90.0,  "pm25_base": 29.0, "wind_base": 12.2, "bearing_base": 55.0, "swing_base": 13.4, "surge_amp": 0.35, "phase": 2.7, "trend_slope": 0.025},
    "bamako":      {"rh_base": 42.0, "dust_base": 42.0,  "pm10_base": 46.0,  "pm25_base": 16.0, "wind_base": 9.4,  "bearing_base": 82.0, "swing_base": 10.6, "surge_amp": 0.12, "phase": 3.5, "trend_slope": -0.015},
}

# Module 2: South Asia Wet-Bulb Heat (pre-monsoon / humid heat stress fixture)
_HEAT_PROFILES: dict[str, dict[str, float]] = {
    "jacobabad": {"tmax_base": 44.5, "tmin_base": 30.2, "rh_base": 42.0, "uv_base": 10.2, "phase": 0.3, "trend_slope": 0.018},
    "kolkata":   {"tmax_base": 37.8, "tmin_base": 28.6, "rh_base": 75.0, "uv_base": 9.4,  "phase": 1.0, "trend_slope": 0.010},
    "dhaka":     {"tmax_base": 35.6, "tmin_base": 26.8, "rh_base": 72.0, "uv_base": 8.9,  "phase": 1.8, "trend_slope": -0.006},
    "new-delhi": {"tmax_base": 39.2, "tmin_base": 25.0, "rh_base": 36.0, "uv_base": 9.1,  "phase": 2.5, "trend_slope": 0.020},
    "lahore":    {"tmax_base": 34.0, "tmin_base": 21.8, "rh_base": 38.0, "uv_base": 7.8,  "phase": 3.2, "trend_slope": -0.014},
}

# Module 3: Tropical Arbovirus Climate Windows
_ARBOVIRUS_PROFILES: dict[str, dict[str, float]] = {
    "manaus":         {"tmean_base": 28.2, "rh_base": 86.0, "rain_daily": 9.5, "phase": 0.2, "trend_slope": 0.004},
    "guayaquil":      {"tmean_base": 27.6, "rh_base": 82.0, "rain_daily": 7.4, "phase": 1.1, "trend_slope": 0.012},
    "rio-de-janeiro": {"tmean_base": 26.5, "rh_base": 76.0, "rain_daily": 5.2, "phase": 2.0, "trend_slope": 0.014},
    "san-juan":       {"tmean_base": 25.4, "rh_base": 71.0, "rain_daily": 3.0, "phase": 2.8, "trend_slope": -0.008},
    "medellin":       {"tmean_base": 20.6, "rh_base": 62.0, "rain_daily": 1.4, "phase": 3.6, "trend_slope": 0.006},
}

# Module 4: Urban Smoke & Inversion Basins
_SMOKE_PROFILES: dict[str, dict[str, float]] = {
    "chiang-rai": {"pm25_base": 124.0, "co_base": 1180.0, "wind_base": 3.6,  "swing_base": 16.8, "rain_prob": 0.02, "phase": 0.5, "trend_slope": 0.015},
    "kathmandu":  {"pm25_base": 102.0, "co_base": 980.0,  "wind_base": 4.2,  "swing_base": 15.6, "rain_prob": 0.03, "phase": 1.2, "trend_slope": 0.008},
    "chiang-mai": {"pm25_base": 76.0,  "co_base": 760.0,  "wind_base": 5.4,  "swing_base": 14.2, "rain_prob": 0.05, "phase": 2.0, "trend_slope": 0.018},
    "hanoi":      {"pm25_base": 48.0,  "co_base": 520.0,  "wind_base": 8.6,  "swing_base": 10.4, "rain_prob": 0.14, "phase": 2.8, "trend_slope": -0.010},
    "vientiane":  {"pm25_base": 24.0,  "co_base": 320.0,  "wind_base": 12.2, "swing_base": 8.8,  "rain_prob": 0.25, "phase": 3.4, "trend_slope": -0.012},
}


def generate_mock_city_series(
    city: CityConfig,
    reference_date: date,
    *,
    region: RegionConfig | None = None,
    history_days: int = 76,
    forecast_days: int = 14,
    aq_forecast_days: int = 5,
) -> list[DailyObservation]:
    """Generate deterministic 90-day synthetic observations & forecast for the city's risk module."""
    module = region.index_module if region else "harmattan_v1"
    if module == "wet_bulb_v1":
        return _gen_wet_bulb(city, reference_date, history_days, forecast_days)
    if module == "arbovirus_v1":
        return _gen_arbovirus(city, reference_date, history_days, forecast_days)
    if module == "smoke_basin_v1":
        return _gen_smoke_basin(city, reference_date, history_days, forecast_days, aq_forecast_days)
    return _gen_harmattan(city, reference_date, history_days, forecast_days, aq_forecast_days)


def _gen_harmattan(
    city: CityConfig,
    reference_date: date,
    history_days: int,
    forecast_days: int,
    aq_forecast_days: int,
) -> list[DailyObservation]:
    profile = _SAHEL_PROFILES.get(
        city.slug,
        {"rh_base": 22.0, "dust_base": 150.0, "pm10_base": 145.0, "pm25_base": 48.0, "wind_base": 16.0, "bearing_base": 45.0, "swing_base": 15.5, "surge_amp": 0.7, "phase": 1.0, "trend_slope": 0.0},
    )
    records: list[DailyObservation] = []
    start_date = reference_date - timedelta(days=history_days - 1)
    for idx in range(history_days + forecast_days):
        dt = start_date + timedelta(days=idx)
        day_offset = (dt - reference_date).days
        kind = "observed" if day_offset <= 0 else "forecast"

        seasonal = max(0.30, min(1.05, 0.38 + (idx / float(history_days)) * 0.62))
        synoptic_wave = 0.5 + 0.5 * math.sin((idx / 12.0) * 2.0 * math.pi + profile["phase"])
        recent_surge = math.exp(-((day_offset - 2.0) ** 2) / 42.0) * 0.28 * profile["surge_amp"]
        forward_drift = max(0, day_offset) * profile["trend_slope"]
        intensity = max(0.20, min(1.22, seasonal * (0.64 + 0.36 * synoptic_wave) + recent_surge + forward_drift))

        rh_mean = max(8.5, min(78.0, profile["rh_base"] / max(0.38, intensity * 0.96)))
        rh_min = max(5.0, rh_mean - (4.0 + 3.0 * synoptic_wave))

        temp_mean = 24.5 + 3.8 * (1.0 - seasonal * 0.6) + 1.2 * math.cos(idx / 8.0)
        swing = max(7.5, min(21.5, profile["swing_base"] * (0.74 + 0.30 * intensity)))
        temp_min = temp_mean - swing * 0.48
        temp_max = temp_mean + swing * 0.52

        wind_speed = max(5.5, min(32.0, profile["wind_base"] * (0.62 + 0.44 * intensity)))
        if profile["bearing_base"] <= 75.0 and intensity >= 0.62:
            wind_dir = (profile["bearing_base"] + 14.0 * math.sin(idx / 4.5)) % 360.0
            harmattan_hours = round(min(24, max(6, 7 + 14 * intensity * profile["surge_amp"])))
        else:
            wind_dir = (105.0 + 40.0 * math.sin(idx / 5.0)) % 360.0
            harmattan_hours = round(max(0, 5 * intensity))

        include_aerosols = day_offset <= aq_forecast_days
        if include_aerosols:
            dust_mean = round(max(18.0, profile["dust_base"] * (intensity**1.35)), 1)
            dust_max = round(dust_mean * (1.35 + 0.25 * synoptic_wave), 1)
            pm10_mean = round(max(24.0, profile["pm10_base"] * (intensity**1.28)), 1)
            pm10_max = round(pm10_mean * (1.32 + 0.22 * synoptic_wave), 1)
            pm25_mean = round(max(11.0, profile["pm25_base"] * (intensity**1.15)), 1)
            uv_max = round(max(5.5, min(11.2, 8.2 + 1.4 * seasonal - 0.002 * dust_mean)), 1)
        else:
            dust_mean = dust_max = pm10_mean = pm10_max = pm25_mean = uv_max = None

        records.append(
            DailyObservation(
                date=dt.isoformat(),
                kind=kind,
                rh_min_pct=round(rh_min, 1),
                rh_mean_pct=round(rh_mean, 1),
                temp_min_c=round(temp_min, 1),
                temp_max_c=round(temp_max, 1),
                temp_mean_c=round(temp_mean, 1),
                wet_bulb_max_c=stull_wet_bulb_c(temp_max, rh_min),
                wet_bulb_mean_c=stull_wet_bulb_c(temp_mean, rh_mean),
                precip_sum_mm=0.0,
                wind_speed_mean_kmh=round(wind_speed, 1),
                wind_dir_dominant_deg=round(wind_dir, 1),
                harmattan_wind_hours=harmattan_hours,
                pm10_mean_ugm3=pm10_mean,
                pm10_max_ugm3=pm10_max,
                pm25_mean_ugm3=pm25_mean,
                dust_mean_ugm3=dust_mean,
                dust_max_ugm3=dust_max,
                uv_index_max=uv_max,
            )
        )
    return records


def _gen_wet_bulb(
    city: CityConfig,
    reference_date: date,
    history_days: int,
    forecast_days: int,
) -> list[DailyObservation]:
    profile = _HEAT_PROFILES.get(
        city.slug,
        {"tmax_base": 38.0, "tmin_base": 26.0, "rh_base": 55.0, "uv_base": 9.0, "phase": 1.0, "trend_slope": 0.0},
    )
    records: list[DailyObservation] = []
    start_date = reference_date - timedelta(days=history_days - 1)
    for idx in range(history_days + forecast_days):
        dt = start_date + timedelta(days=idx)
        day_offset = (dt - reference_date).days
        kind = "observed" if day_offset <= 0 else "forecast"

        ramp = 0.72 + (idx / float(history_days)) * 0.28
        wave = math.sin((idx / 11.0) * 2.0 * math.pi + profile["phase"])
        drift = max(0, day_offset) * profile["trend_slope"]

        tmax = profile["tmax_base"] * (0.88 + 0.12 * ramp) + 2.4 * wave + drift * 14.0
        tmin = profile["tmin_base"] * (0.86 + 0.14 * ramp) + 1.8 * wave + drift * 10.0
        tmean = (tmax + tmin) / 2.0
        rh_mean = max(18.0, min(92.0, profile["rh_base"] + 8.0 * math.cos(idx / 9.0 + profile["phase"])))
        rh_min = max(12.0, rh_mean - 14.0)

        # Daily peak wet-bulb occurs during humid late afternoon / high heat-index window
        tw_max = stull_wet_bulb_c(tmax - 1.2, min(95.0, rh_mean + 4.0))
        tw_mean = stull_wet_bulb_c(tmean, rh_mean)
        uv_max = round(max(4.5, min(11.8, profile["uv_base"] + 0.8 * wave)), 1)
        wind_speed = round(max(4.5, 10.5 + 3.5 * math.sin(idx / 6.0)), 1)

        records.append(
            DailyObservation(
                date=dt.isoformat(),
                kind=kind,
                rh_min_pct=round(rh_min, 1),
                rh_mean_pct=round(rh_mean, 1),
                temp_min_c=round(tmin, 1),
                temp_max_c=round(tmax, 1),
                temp_mean_c=round(tmean, 1),
                wet_bulb_max_c=tw_max,
                wet_bulb_mean_c=tw_mean,
                precip_sum_mm=round(max(0.0, 4.0 * math.sin(idx / 7.0) - 2.6), 1),
                wind_speed_mean_kmh=wind_speed,
                wind_dir_dominant_deg=round((220.0 + 35.0 * wave) % 360.0, 1),
                uv_index_max=uv_max,
            )
        )
    return records


def _gen_arbovirus(
    city: CityConfig,
    reference_date: date,
    history_days: int,
    forecast_days: int,
) -> list[DailyObservation]:
    profile = _ARBOVIRUS_PROFILES.get(
        city.slug,
        {"tmean_base": 26.5, "rh_base": 76.0, "rain_daily": 5.5, "phase": 1.0, "trend_slope": 0.0},
    )
    records: list[DailyObservation] = []
    start_date = reference_date - timedelta(days=history_days - 1)
    for idx in range(history_days + forecast_days):
        dt = start_date + timedelta(days=idx)
        day_offset = (dt - reference_date).days
        kind = "observed" if day_offset <= 0 else "forecast"

        wave = math.sin((idx / 13.0) * 2.0 * math.pi + profile["phase"])
        drift = max(0, day_offset) * profile["trend_slope"]
        tmean = profile["tmean_base"] + 1.6 * wave + drift * 8.0
        tmin = tmean - 3.6
        tmax = tmean + 4.0
        rh_mean = max(48.0, min(95.0, profile["rh_base"] + 6.5 * math.cos(idx / 10.0 + profile["phase"]) + drift * 18.0))
        rh_min = max(35.0, rh_mean - 13.0)

        # Realistic intermittent tropical convective showers
        shower_pulse = max(0.0, math.sin(idx * 0.72 + profile["phase"]) + 0.35)
        precip = round(profile["rain_daily"] * (shower_pulse**1.6) * (1.0 + max(0.0, drift * 2.5)), 1)

        records.append(
            DailyObservation(
                date=dt.isoformat(),
                kind=kind,
                rh_min_pct=round(rh_min, 1),
                rh_mean_pct=round(rh_mean, 1),
                temp_min_c=round(tmin, 1),
                temp_max_c=round(tmax, 1),
                temp_mean_c=round(tmean, 1),
                wet_bulb_max_c=stull_wet_bulb_c(tmax - 1.0, rh_mean),
                wet_bulb_mean_c=stull_wet_bulb_c(tmean, rh_mean),
                precip_sum_mm=precip,
                wind_speed_mean_kmh=round(max(4.0, 9.2 + 2.8 * math.sin(idx / 5.0)), 1),
                wind_dir_dominant_deg=round((95.0 + 30.0 * wave) % 360.0, 1),
                uv_index_max=round(max(5.0, 9.2 - 0.12 * precip), 1),
            )
        )
    return records


def _gen_smoke_basin(
    city: CityConfig,
    reference_date: date,
    history_days: int,
    forecast_days: int,
    aq_forecast_days: int,
) -> list[DailyObservation]:
    profile = _SMOKE_PROFILES.get(
        city.slug,
        {"pm25_base": 65.0, "co_base": 650.0, "wind_base": 6.0, "swing_base": 13.5, "rain_prob": 0.08, "phase": 1.0, "trend_slope": 0.0},
    )
    records: list[DailyObservation] = []
    start_date = reference_date - timedelta(days=history_days - 1)
    for idx in range(history_days + forecast_days):
        dt = start_date + timedelta(days=idx)
        day_offset = (dt - reference_date).days
        kind = "observed" if day_offset <= 0 else "forecast"

        seasonal = 0.52 + (idx / float(history_days)) * 0.48
        wave = 0.5 + 0.5 * math.sin((idx / 11.0) * 2.0 * math.pi + profile["phase"])
        drift = max(0, day_offset) * profile["trend_slope"]
        intensity = max(0.25, min(1.25, seasonal * (0.68 + 0.35 * wave) + drift))

        # Rain events occasionally scour smoke in wetter cities
        rain_trigger = (math.sin(idx * 1.17 + profile["phase"]) + 1.0) / 2.0
        precip = round(12.0 * (rain_trigger - (1.0 - profile["rain_prob"])) / max(0.01, profile["rain_prob"]), 1) if rain_trigger > (1.0 - profile["rain_prob"]) else 0.0
        washout = 0.45 if precip >= 3.0 else 1.0

        wind_speed = max(2.2, min(22.0, profile["wind_base"] / max(0.45, intensity * 0.92)))
        temp_mean = 20.5 + 3.0 * math.sin(idx / 15.0 + profile["phase"])
        swing = max(6.0, min(20.0, profile["swing_base"] * (0.75 + 0.30 * intensity)))
        temp_min = temp_mean - swing * 0.48
        temp_max = temp_mean + swing * 0.52
        rh_mean = max(35.0, min(88.0, 66.0 - 12.0 * (intensity - 0.5) + (14.0 if precip > 0 else 0.0)))
        rh_min = max(22.0, rh_mean - 18.0)

        include_aerosols = day_offset <= aq_forecast_days
        if include_aerosols:
            pm25 = round(max(8.0, profile["pm25_base"] * (intensity**1.25) * washout), 1)
            pm10 = round(pm25 * 1.48, 1)
            co = round(max(180.0, profile["co_base"] * (intensity**1.12) * washout), 1)
            uv_max = round(max(4.5, 8.2 - 0.012 * pm25), 1)
        else:
            pm25 = pm10 = co = uv_max = None

        records.append(
            DailyObservation(
                date=dt.isoformat(),
                kind=kind,
                rh_min_pct=round(rh_min, 1),
                rh_mean_pct=round(rh_mean, 1),
                temp_min_c=round(temp_min, 1),
                temp_max_c=round(temp_max, 1),
                temp_mean_c=round(temp_mean, 1),
                wet_bulb_max_c=stull_wet_bulb_c(temp_max, rh_min),
                wet_bulb_mean_c=stull_wet_bulb_c(temp_mean, rh_mean),
                precip_sum_mm=precip,
                wind_speed_mean_kmh=round(wind_speed, 1),
                wind_dir_dominant_deg=round((245.0 + 35.0 * wave) % 360.0, 1),
                pm10_mean_ugm3=pm10,
                pm10_max_ugm3=round(pm10 * 1.32, 1) if pm10 is not None else None,
                pm25_mean_ugm3=pm25,
                dust_mean_ugm3=round(pm25 * 0.35, 1) if pm25 is not None else None,
                co_mean_ugm3=co,
                uv_index_max=uv_max,
            )
        )
    return records
