"""1991-2020 ERA5-Land normals, used to say how a day compares with normal for the season.

The reference period never changes, so normals are computed once with `hww-etl compute-baselines`
and committed; daily runs only read the files. Both ERA5-Land and the past forecasts used to
line it up with the daily feed come from Open-Meteo, which needs no key.
"""

from __future__ import annotations

import json
import math
import statistics
import time
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

import httpx

from hww_etl.config import CityConfig, RegionConfig

ARCHIVE_API_URL = "https://archive-api.open-meteo.com/v1/archive"
PAST_FORECAST_API_URL = "https://historical-forecast-api.open-meteo.com/v1/forecast"
USER_AGENT = "HumanWeatherWellnessMonitor/1.1 (non-commercial; CC BY 4.0)"
SOURCE = "ERA5-Land via Open-Meteo Historical Weather API"
MEASURED_MODE = "era5_land_feed_adjusted"

# The feed shifted by up to about 1°C in many cities around November 2024, so only the two full years
# since then describe today's feed. If it shifts again, move this window and recompute.
OVERLAP_PERIOD = ("2024-12-01", "2026-11-30")
# Largest year-to-year spread of the feed offset, as a share of normal day-to-day variation
MAX_OFFSET_SPREAD = 0.5
_MIN_OVERLAP_YEARS = 2
_MIN_DAYS_PER_MONTH = 25
_MIN_CLIMATE_DAYS = 800
_MAX_ATTEMPTS = 5

# ISO date -> (mean temperature in °C, mean relative humidity in %)
DailyMeans = dict[str, tuple[float, float]]


@dataclass(frozen=True)
class ClimatologyDay:
    """Climatology for one calendar day. Every field is None unless it was really measured."""

    rh_mean: float | None = None
    rh_std: float | None = None
    temp_mean: float | None = None
    temp_std: float | None = None
    wind_mean: float | None = None
    wind_std: float | None = None
    risk_p10: float | None = None
    risk_p50: float | None = None
    risk_p90: float | None = None


class BaselineStore:
    """Loads monthly 1991-2020 climatology baselines and smoothly interpolates per calendar date."""

    def __init__(self, raw: dict[str, Any]) -> None:
        self.raw = raw
        self.period: str = raw.get("baseline_period", "1991-2020")
        self.source: str = raw.get("source", SOURCE)
        self.mode: str = raw.get("mode", "")
        self._cities: dict[str, dict[int, dict[str, float | None]]] = {}
        for slug, payload in raw.get("cities", {}).items():
            self._cities[slug] = {
                int(month): {k: None if v is None else float(v) for k, v in vals.items()}
                for month, vals in payload.get("monthly", {}).items()
            }

    @property
    def is_measured(self) -> bool:
        """True only for baselines computed from ERA5-Land; anything else is never published."""
        return self.mode == MEASURED_MODE and bool(self._cities)

    @classmethod
    def from_file(cls, path: Path) -> BaselineStore:
        return cls(json.loads(path.read_text(encoding="utf-8")))

    def for_date(self, city_slug: str, dt: date) -> ClimatologyDay:
        """Linearly interpolate monthly climatology around mid-month (day 15) for smooth daily curves."""
        months = self._cities.get(city_slug)
        if not self.is_measured or not months:
            return ClimatologyDay()

        mid_day = 15.0
        if dt.day >= mid_day:
            m1 = dt.month
            m2 = 1 if dt.month == 12 else dt.month + 1
            frac = (dt.day - mid_day) / 30.0
        else:
            m2 = dt.month
            m1 = 12 if dt.month == 1 else dt.month - 1
            frac = (dt.day + 15.0) / 30.0
        frac = max(0.0, min(1.0, frac))

        a = months[m1]
        b = months[m2]

        def lerp(key: str, floor: float | None = None) -> float | None:
            lo, hi = a.get(key), b.get(key)
            if lo is None or hi is None:
                return None
            val = round(lo * (1.0 - frac) + hi * frac, 2)
            return val if floor is None else max(floor, val)

        return ClimatologyDay(
            rh_mean=lerp("rh_mean"),
            rh_std=lerp("rh_std", 1.0),
            temp_mean=lerp("temp_mean"),
            temp_std=lerp("temp_std", 0.5),
            wind_mean=lerp("wind_mean"),
            wind_std=lerp("wind_std", 0.5),
            risk_p10=lerp("risk_p10"),
            risk_p50=lerp("risk_p50"),
            risk_p90=lerp("risk_p90"),
        )


def _daily_means(data: dict[str, Any]) -> DailyMeans:
    daily = data["daily"]
    return {
        day: (float(t), float(rh))
        for day, t, rh in zip(
            daily["time"], daily["temperature_2m_mean"], daily["relative_humidity_2m_mean"], strict=True
        )
        if t is not None and rh is not None
    }


def fetch_daily_means(client: httpx.Client, url: str, city: CityConfig, start: str, end: str) -> DailyMeans:
    """Daily UTC mean temperature and humidity, waiting whenever Open-Meteo's per-minute limit is close."""
    params: dict[str, Any] = {
        "latitude": city.lat,
        "longitude": city.lon,
        "start_date": start,
        "end_date": end,
        "daily": "temperature_2m_mean,relative_humidity_2m_mean",
        "timezone": "UTC",
    }
    if url == ARCHIVE_API_URL:
        params["models"] = "era5_land"
    for attempt in range(1, _MAX_ATTEMPTS + 1):
        try:
            resp = client.get(url, params=params)
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            if attempt == _MAX_ATTEMPTS:
                raise
            limited = isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code == 429
            time.sleep(61 if limited else 3 * attempt)
            continue
        # A 30-year request costs about 160 of the 600 units allowed per minute
        if float(resp.headers.get("X-RateLimit-Remaining", 600)) < 200:
            time.sleep(max(1.0, min(61.0, float(resp.headers.get("X-RateLimit-Reset", 0)) - time.time() + 1)))
        return _daily_means(resp.json())
    raise AssertionError("unreachable")


def _by_year(days: DailyMeans, month: int) -> dict[str, list[str]]:
    years: dict[str, list[str]] = defaultdict(list)
    for day in days:
        if int(day[5:7]) == month:
            years[day[:4]].append(day)
    return years


def build_monthly_climatology(
    climate: DailyMeans, overlap_era5: DailyMeans, overlap_feed: DailyMeans
) -> dict[str, dict[str, float | None]]:
    """Monthly 1991-2020 normals, shifted onto the scale of the daily weather feed.

    The feed and ERA5-Land disagree systematically in some cities (Jacobabad's feed is far drier),
    so an uncorrected comparison would call ordinary days unusual. Each month is shifted by the
    average feed-minus-ERA5-Land difference over the overlap years. If that difference varies too
    much between years to be trusted, the month is left null and no comparison is published.
    """
    shared = {day: overlap_era5[day] for day in overlap_era5 if day in overlap_feed}
    monthly: dict[str, dict[str, float | None]] = {}
    for month in range(1, 13):
        climate_days = [v for day, v in climate.items() if int(day[5:7]) == month]
        if len(climate_days) < _MIN_CLIMATE_DAYS:
            raise RuntimeError(f"Only {len(climate_days)} ERA5-Land days for month {month}")
        overlap_years = [days for days in _by_year(shared, month).values() if len(days) >= _MIN_DAYS_PER_MONTH]
        out: dict[str, float | None] = {}
        for i, (key, floor) in enumerate((("temp", 0.5), ("rh", 1.0))):
            values = [v[i] for v in climate_days]
            std = max(floor, statistics.stdev(values))
            offsets = [statistics.mean(overlap_feed[d][i] - shared[d][i] for d in days) for days in overlap_years]
            trusted = len(offsets) >= _MIN_OVERLAP_YEARS and statistics.stdev(offsets) <= MAX_OFFSET_SPREAD * std
            offset = statistics.mean(offsets) if trusted else None
            mean = None if offset is None else statistics.mean(values) + offset
            if key == "rh" and mean is not None:
                mean = max(0.0, min(100.0, mean))
            out[f"{key}_mean"] = None if mean is None else round(mean, 2)
            out[f"{key}_std"] = round(std, 2)
            out[f"{key}_feed_offset"] = None if offset is None else round(offset, 2)
        monthly[str(month)] = out
    return monthly


def compute_era5_land_baselines(region: RegionConfig, output_path: Path) -> dict[str, Any]:
    """Compute and save feed-adjusted 1991-2020 normals for every city in a region."""
    cities: dict[str, Any] = {}
    with httpx.Client(timeout=120.0, headers={"User-Agent": USER_AGENT}) as client:
        for city in region.cities:
            climate = fetch_daily_means(client, ARCHIVE_API_URL, city, "1991-01-01", "2020-12-31")
            era5 = fetch_daily_means(client, ARCHIVE_API_URL, city, *OVERLAP_PERIOD)
            feed = fetch_daily_means(client, PAST_FORECAST_API_URL, city, *OVERLAP_PERIOD)
            cities[city.slug] = {"monthly": build_monthly_climatology(climate, era5, feed)}
    payload = {
        "schema_version": "2.0.0",
        "region_id": region.id,
        "baseline_period": "1991-2020",
        "source": SOURCE,
        "mode": MEASURED_MODE,
        "feed_overlap_period": "/".join(OVERLAP_PERIOD),
        "note": (
            "Means are ERA5-Land 1991-2020 plus *_feed_offset, the average difference between the daily "
            "weather feed and ERA5-Land. A null mean means that difference was too variable to correct."
        ),
        "cities": cities,
    }
    # Written only after every city succeeds, so a failed run never leaves a partial baseline
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return payload


def zscore(value: float | None, mean: float | None, std: float | None) -> float | None:
    if value is None or mean is None or std is None or std <= 0 or math.isnan(value):
        return None
    return round((value - mean) / std, 2)


def _comparison(z: float | None, above: str, below: str) -> str | None:
    """Within one standard deviation is an ordinary day; beyond two is rare for the season."""
    if z is None:
        return None
    if abs(z) < 1.0:
        return "near normal"
    return f"{'much ' if abs(z) >= 2.0 else ''}{above if z > 0 else below} than normal"


def compare_to_normal(temp: float | None, rh: float | None, clim: ClimatologyDay) -> dict[str, Any]:
    """Departures of one day's mean temperature and humidity from the normal for the time of year."""

    def departure(value: float | None, mean: float | None) -> float | None:
        return None if value is None or mean is None else round(value - mean, 1) + 0.0  # no "-0.0"

    return {
        "temp_normal_c": clim.temp_mean,
        "temp_departure_c": departure(temp, clim.temp_mean),
        "temp_comparison": _comparison(zscore(temp, clim.temp_mean, clim.temp_std), "warmer", "cooler"),
        "rh_normal_pct": clim.rh_mean,
        "rh_departure_pts": departure(rh, clim.rh_mean),
        "rh_comparison": _comparison(zscore(rh, clim.rh_mean, clim.rh_std), "more humid", "drier"),
    }


def normal_text(place: str, day: date, temp: float | None, rh: float | None, comparison: dict[str, Any]) -> str | None:
    """Plain sentence(s) on how the day compares with normal, or None if nothing can be compared."""
    parts = []
    if comparison["temp_departure_c"] is not None:
        d = comparison["temp_departure_c"]
        parts.append(
            f"average temperature {temp:.1f}°C, {comparison['temp_comparison']} "
            f"({abs(d):.1f}°C {'above' if d >= 0 else 'below'} the usual {comparison['temp_normal_c']:.1f}°C)"
        )
    if comparison["rh_departure_pts"] is not None:
        d = comparison["rh_departure_pts"]
        parts.append(
            f"average humidity {rh:.0f}%, {comparison['rh_comparison']} "
            f"({abs(d):.0f} points {'above' if d >= 0 else 'below'} the usual {comparison['rh_normal_pct']:.0f}%)"
        )
    if not parts:
        return None
    return f"{place} on {day:%b} {day.day}: {'; '.join(parts)}. Usual means the 1991-2020 average for the time of year."
