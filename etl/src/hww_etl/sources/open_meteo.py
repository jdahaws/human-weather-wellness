"""Open-Meteo Free Forecast & CAMS Air Quality API client (no API key, strictly non-commercial)."""

from __future__ import annotations

import math
import time
from collections import defaultdict
from datetime import date
from typing import Any, Self

import httpx

from hww_etl.config import CityConfig
from hww_etl.indices.common import stull_wet_bulb_c
from hww_etl.models import DailyObservation

WEATHER_API_URL = "https://api.open-meteo.com/v1/forecast"
AIR_QUALITY_API_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"

# A daily min/max/mean from only a few hours is misleading, so sparser days count as missing.
MIN_HOURS_PER_DAY = 18


def is_harmattan_bearing(deg: float, min_cw: float = 345.0, max_cw: float = 75.0) -> bool:
    """Return True if meteorological wind direction (coming FROM) is in the N/NE Harmattan sector."""
    angle = deg % 360.0
    if min_cw > max_cw:
        return angle >= min_cw or angle <= max_cw
    return min_cw <= angle <= max_cw


def circular_mean_deg(angles_deg: list[float]) -> float | None:
    """Compute circular mean of meteorological wind directions in degrees [0, 360)."""
    if not angles_deg:
        return None
    sin_sum = sum(math.sin(math.radians(a)) for a in angles_deg)
    cos_sum = sum(math.cos(math.radians(a)) for a in angles_deg)
    if abs(sin_sum) < 1e-9 and abs(cos_sum) < 1e-9:
        return None
    deg = math.degrees(math.atan2(sin_sum, cos_sum)) % 360.0
    return round(deg, 1)


def _safe_mean(values: list[float]) -> float | None:
    return round(sum(values) / len(values), 2) if values else None


def _safe_min(values: list[float]) -> float | None:
    return round(min(values), 2) if values else None


def _safe_max(values: list[float]) -> float | None:
    return round(max(values), 2) if values else None


def _safe_sum(values: list[float]) -> float | None:
    return round(sum(values), 2) if values else None


class OpenMeteoClient:
    """Fetches hourly meteorological and CAMS air quality series and rolls up into UTC daily records."""

    def __init__(self, timeout_s: float = 25.0, max_retries: int = 3) -> None:
        self._client = httpx.Client(
            timeout=timeout_s,
            headers={"User-Agent": "HumanWeatherWellnessMonitor/1.1 (non-commercial; CC BY 4.0)"},
        )
        self._max_retries = max_retries

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    def _get_json(self, url: str, params: dict[str, Any]) -> dict[str, Any]:
        last_exc: Exception | None = None
        for attempt in range(1, self._max_retries + 1):
            try:
                resp = self._client.get(url, params=params)
                resp.raise_for_status()
                return resp.json()
            except Exception as exc:  # noqa: BLE001
                last_exc = exc
                if attempt < self._max_retries:
                    time.sleep(1.5 * attempt)
        assert last_exc is not None
        raise last_exc

    def fetch_city_daily(
        self,
        city: CityConfig,
        reference_date: date,
        *,
        past_days: int = 76,
        forecast_days: int = 14,
        aq_forecast_days: int = 5,
        include_air_quality: bool = True,
        bearing_min_cw: float = 345.0,
        bearing_max_cw: float = 75.0,
    ) -> tuple[list[DailyObservation], dict[str, str]]:
        """Fetch weather (+ optional CAMS air quality) and aggregate into daily UTC records.

        `forecast_days` and `aq_forecast_days` count days AFTER today. Open-Meteo counts today as
        forecast day 1, so one extra day is requested.
        """
        status_notes: dict[str, str] = {"weather": "ok", "air_quality": "ok"}

        weather_params = {
            "latitude": city.lat,
            "longitude": city.lon,
            "hourly": "temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m",
            "wind_speed_unit": "kmh",
            "timezone": "UTC",
            "past_days": min(past_days, 92),
            "forecast_days": min(forecast_days + 1, 16),
        }
        weather_data = self._get_json(WEATHER_API_URL, weather_params)

        aq_data: dict[str, Any] | None = None
        if include_air_quality:
            try:
                aq_params = {
                    "latitude": city.lat,
                    "longitude": city.lon,
                    "hourly": "pm10,pm2_5,dust,carbon_monoxide,uv_index",
                    "timezone": "UTC",
                    "past_days": min(past_days, 92),
                    "forecast_days": min(aq_forecast_days + 1, 7),
                }
                aq_data = self._get_json(AIR_QUALITY_API_URL, aq_params)
            except Exception as exc:  # noqa: BLE001
                status_notes["air_quality"] = f"degraded: {exc}"

        by_day: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
        harmattan_hours: dict[str, int] = defaultdict(int)

        w_hourly = weather_data.get("hourly", {})
        w_times = w_hourly.get("time", [])
        temps = w_hourly.get("temperature_2m", [])
        rhs = w_hourly.get("relative_humidity_2m", [])
        precips = w_hourly.get("precipitation", [])
        w_speeds = w_hourly.get("wind_speed_10m", [])
        w_dirs = w_hourly.get("wind_direction_10m", [])

        for i, ts in enumerate(w_times):
            day_str = ts[:10]
            t_val = float(temps[i]) if i < len(temps) and temps[i] is not None else None
            rh_val = float(rhs[i]) if i < len(rhs) and rhs[i] is not None else None
            if t_val is not None:
                by_day[day_str]["temp"].append(t_val)
            if rh_val is not None:
                by_day[day_str]["rh"].append(rh_val)
            if t_val is not None and rh_val is not None:
                by_day[day_str]["wet_bulb"].append(stull_wet_bulb_c(t_val, rh_val))
            if i < len(precips) and precips[i] is not None:
                by_day[day_str]["precip"].append(float(precips[i]))
            if i < len(w_speeds) and w_speeds[i] is not None:
                by_day[day_str]["wind_speed"].append(float(w_speeds[i]))
            if i < len(w_dirs) and w_dirs[i] is not None:
                deg = float(w_dirs[i])
                by_day[day_str]["wind_dir"].append(deg)
                speed_val = float(w_speeds[i]) if i < len(w_speeds) and w_speeds[i] is not None else 0.0
                if speed_val >= 8.0 and is_harmattan_bearing(deg, bearing_min_cw, bearing_max_cw):
                    harmattan_hours[day_str] += 1

        if aq_data is not None:
            aq_hourly = aq_data.get("hourly", {})
            aq_times = aq_hourly.get("time", [])
            pm10s = aq_hourly.get("pm10", [])
            pm25s = aq_hourly.get("pm2_5", [])
            dusts = aq_hourly.get("dust", [])
            cos = aq_hourly.get("carbon_monoxide", [])
            uvs = aq_hourly.get("uv_index", [])
            for i, ts in enumerate(aq_times):
                day_str = ts[:10]
                if i < len(pm10s) and pm10s[i] is not None:
                    by_day[day_str]["pm10"].append(float(pm10s[i]))
                if i < len(pm25s) and pm25s[i] is not None:
                    by_day[day_str]["pm25"].append(float(pm25s[i]))
                if i < len(dusts) and dusts[i] is not None:
                    by_day[day_str]["dust"].append(float(dusts[i]))
                if i < len(cos) and cos[i] is not None:
                    by_day[day_str]["co"].append(float(cos[i]))
                if i < len(uvs) and uvs[i] is not None:
                    by_day[day_str]["uv"].append(float(uvs[i]))

        ref_str = reference_date.isoformat()
        records: list[DailyObservation] = []
        for day_str in sorted(by_day.keys()):
            buckets: dict[str, list[float]] = defaultdict(
                list,
                {k: v for k, v in by_day[day_str].items() if len(v) >= MIN_HOURS_PER_DAY},
            )
            kind = "observed" if day_str <= ref_str else "forecast"
            records.append(
                DailyObservation(
                    date=day_str,
                    kind=kind,
                    rh_min_pct=_safe_min(buckets["rh"]),
                    rh_mean_pct=_safe_mean(buckets["rh"]),
                    temp_min_c=_safe_min(buckets["temp"]),
                    temp_max_c=_safe_max(buckets["temp"]),
                    temp_mean_c=_safe_mean(buckets["temp"]),
                    wet_bulb_max_c=_safe_max(buckets["wet_bulb"]),
                    wet_bulb_mean_c=_safe_mean(buckets["wet_bulb"]),
                    precip_sum_mm=_safe_sum(buckets["precip"]),
                    wind_speed_mean_kmh=_safe_mean(buckets["wind_speed"]),
                    wind_dir_dominant_deg=circular_mean_deg(buckets["wind_dir"]),
                    harmattan_wind_hours=harmattan_hours.get(day_str, 0) if buckets["wind_dir"] else None,
                    pm10_mean_ugm3=_safe_mean(buckets["pm10"]),
                    pm10_max_ugm3=_safe_max(buckets["pm10"]),
                    pm25_mean_ugm3=_safe_mean(buckets["pm25"]),
                    dust_mean_ugm3=_safe_mean(buckets["dust"]),
                    dust_max_ugm3=_safe_max(buckets["dust"]),
                    co_mean_ugm3=_safe_mean(buckets["co"]),
                    uv_index_max=_safe_max(buckets["uv"]),
                )
            )
        return records, status_notes
