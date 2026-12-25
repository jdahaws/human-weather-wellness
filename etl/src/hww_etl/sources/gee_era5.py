"""Google Earth Engine ECMWF/ERA5_LAND/DAILY_AGGR 1991-2020 climatology baselines.

Climatology baselines cover a fixed 30-year WMO reference period (1991-2020), so they
are precomputed on demand via `hww-etl compute-baselines --region <id>` and loaded locally
during daily ETL runs without burning daily GEE quota.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from hww_etl.config import RegionConfig, RuntimeSettings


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
        self.source: str = raw.get("source", "ECMWF/ERA5_LAND/DAILY_AGGR")
        self.mode: str = raw.get("mode", "seeded_climatology")
        self._cities: dict[str, dict[int, dict[str, float | None]]] = {}
        for slug, payload in raw.get("cities", {}).items():
            self._cities[slug] = {
                int(month): {k: None if v is None else float(v) for k, v in vals.items()}
                for month, vals in payload.get("monthly", {}).items()
            }

    @property
    def is_measured(self) -> bool:
        """True only for baselines computed from ERA5-Land; seeded placeholders are never published."""
        return self.mode == "gee_computed" and bool(self._cities)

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


def compute_era5_land_baselines_gee(
    region: RegionConfig,
    settings: RuntimeSettings,
    output_path: Path,
    start_year: int = 1991,
    end_year: int = 2020,
) -> dict[str, Any]:
    """Compute 1991-2020 monthly climatology over each city polygon from ECMWF/ERA5_LAND/DAILY_AGGR.

    Derives relative humidity from temperature_2m and dewpoint_temperature_2m via the
    August-Roche-Magnus equation.

    Only temperature and humidity are produced. Risk percentiles are left null because the
    composite indices need inputs (aerosols, hourly wet-bulb, rain windows) this dataset lacks,
    and wind is left null because speed from daily-mean u/v is not comparable to mean hourly speed.
    """
    try:
        import ee  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "earthengine-api is not installed. Run `uv sync --extra gee` to compute live GEE baselines."
        ) from exc

    if settings.gee_service_account_key_path:
        key_path = Path(settings.gee_service_account_key_path)
        key_data = json.loads(key_path.read_text(encoding="utf-8"))
        creds = ee.ServiceAccountCredentials(key_data["client_email"], str(key_path))
        ee.Initialize(credentials=creds, project=settings.gee_project_id)
    else:
        ee.Initialize(project=settings.gee_project_id)

    collection = (
        ee.ImageCollection("ECMWF/ERA5_LAND/DAILY_AGGR")
        .filterDate(f"{start_year}-01-01", f"{end_year + 1}-01-01")
    )

    def add_derived_bands(img: Any) -> Any:
        t_c = img.select("temperature_2m").subtract(273.15).rename("temp_c")
        td_c = img.select("dewpoint_temperature_2m").subtract(273.15).rename("dewpoint_c")
        # August-Roche-Magnus relative humidity (%)
        es = t_c.multiply(17.625).divide(t_c.add(243.04)).exp()
        ea = td_c.multiply(17.625).divide(td_c.add(243.04)).exp()
        rh = ea.divide(es).multiply(100.0).clamp(0.0, 100.0).rename("rh_pct")
        return img.addBands([t_c, rh]).select(["temp_c", "rh_pct"])

    derived = collection.map(add_derived_bands)

    cities_out: dict[str, Any] = {}
    for city in region.cities:
        geom = ee.Geometry.Point([city.lon, city.lat]).buffer(city.buffer_km * 1000.0)
        monthly: dict[str, Any] = {}
        for month in range(1, 13):
            m_col = derived.filter(ee.Filter.calendarRange(month, month, "month"))
            stats_img = m_col.reduce(
                ee.Reducer.mean().combine(ee.Reducer.stdDev(), sharedInputs=True)
            )
            reduced = stats_img.reduceRegion(
                reducer=ee.Reducer.mean(),
                geometry=geom,
                scale=11132,
                maxPixels=1e7,
            ).getInfo()

            keys = ("rh_pct_mean", "rh_pct_stdDev", "temp_c_mean", "temp_c_stdDev")
            missing = [k for k in keys if reduced.get(k) is None]
            if missing:
                raise RuntimeError(f"ERA5-Land returned no {missing} for {city.slug}, month {month}")

            monthly[str(month)] = {
                "rh_mean": round(float(reduced["rh_pct_mean"]), 2),
                "rh_std": round(max(1.0, float(reduced["rh_pct_stdDev"])), 2),
                "temp_mean": round(float(reduced["temp_c_mean"]), 2),
                "temp_std": round(max(0.5, float(reduced["temp_c_stdDev"])), 2),
                "wind_mean": None,
                "wind_std": None,
                "risk_p10": None,
                "risk_p50": None,
                "risk_p90": None,
            }
        cities_out[city.slug] = {"monthly": monthly}

    payload = {
        "schema_version": "1.0.0",
        "region_id": region.id,
        "baseline_period": f"{start_year}-{end_year}",
        "source": "ECMWF/ERA5_LAND/DAILY_AGGR",
        "mode": "gee_computed",
        "cities": cities_out,
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return payload


def zscore(value: float | None, mean: float | None, std: float | None) -> float | None:
    if value is None or mean is None or std is None or std <= 0 or math.isnan(value):
        return None
    return round((value - mean) / std, 2)
