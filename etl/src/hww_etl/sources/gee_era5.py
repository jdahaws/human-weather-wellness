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
    rh_mean: float
    rh_std: float
    temp_mean: float
    temp_std: float
    wind_mean: float
    wind_std: float
    risk_p10: float
    risk_p50: float
    risk_p90: float


class BaselineStore:
    """Loads monthly 1991-2020 climatology baselines and smoothly interpolates per calendar date."""

    def __init__(self, raw: dict[str, Any]) -> None:
        self.raw = raw
        self.period: str = raw.get("baseline_period", "1991-2020")
        self.source: str = raw.get("source", "ECMWF/ERA5_LAND/DAILY_AGGR")
        self.mode: str = raw.get("mode", "seeded_climatology")
        self._cities: dict[str, dict[int, dict[str, float]]] = {}
        for slug, payload in raw.get("cities", {}).items():
            self._cities[slug] = {
                int(month): {k: float(v) for k, v in vals.items()}
                for month, vals in payload.get("monthly", {}).items()
            }

    @classmethod
    def from_file(cls, path: Path) -> BaselineStore:
        return cls(json.loads(path.read_text(encoding="utf-8")))

    def for_date(self, city_slug: str, dt: date) -> ClimatologyDay:
        """Linearly interpolate monthly climatology around mid-month (day 15) for smooth daily curves."""
        months = self._cities.get(city_slug)
        if not months:
            return ClimatologyDay(
                rh_mean=30.0,
                rh_std=8.0,
                temp_mean=28.0,
                temp_std=2.5,
                wind_mean=12.0,
                wind_std=3.0,
                risk_p10=15.0,
                risk_p50=35.0,
                risk_p90=60.0,
            )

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

        def lerp(key: str) -> float:
            return round(a[key] * (1.0 - frac) + b[key] * frac, 2)

        return ClimatologyDay(
            rh_mean=lerp("rh_mean"),
            rh_std=max(1.0, lerp("rh_std")),
            temp_mean=lerp("temp_mean"),
            temp_std=max(0.5, lerp("temp_std")),
            wind_mean=lerp("wind_mean"),
            wind_std=max(0.5, lerp("wind_std")),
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
    August-Roche-Magnus equation, and wind speed (km/h) from u/v_component_of_wind_10m.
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
        u = img.select("u_component_of_wind_10m")
        v = img.select("v_component_of_wind_10m")
        wind_kmh = u.hypot(v).multiply(3.6).rename("wind_kmh")
        return img.addBands([t_c, rh, wind_kmh]).select(["temp_c", "rh_pct", "wind_kmh"])

    derived = collection.map(add_derived_bands)

    cities_out: dict[str, Any] = {}
    for city in region.cities:
        geom = ee.Geometry.Point([city.lon, city.lat]).buffer(city.buffer_km * 1000.0)
        monthly: dict[str, Any] = {}
        for month in range(1, 13):
            m_col = derived.filter(ee.Filter.calendarRange(month, month, "month"))
            stats_img = m_col.reduce(
                ee.Reducer.mean()
                .combine(ee.Reducer.stdDev(), sharedInputs=True)
                .combine(ee.Reducer.percentile([10, 50, 90]), sharedInputs=True)
            )
            reduced = stats_img.reduceRegion(
                reducer=ee.Reducer.mean(),
                geometry=geom,
                scale=11132,
                maxPixels=1e7,
            ).getInfo()

            rh_mean = float(reduced.get("rh_pct_mean") or 30.0)
            rh_std = max(1.0, float(reduced.get("rh_pct_stdDev") or 6.0))
            temp_mean = float(reduced.get("temp_c_mean") or 27.0)
            temp_std = max(0.5, float(reduced.get("temp_c_stdDev") or 2.0))
            wind_mean = float(reduced.get("wind_kmh_mean") or 12.0)
            wind_std = max(0.5, float(reduced.get("wind_kmh_stdDev") or 3.0))

            # Map meteorological climatology quantiles to reference Harmattan baseline risk envelope
            rh_p10 = float(reduced.get("rh_pct_p10") or max(5.0, rh_mean - 1.28 * rh_std))
            rh_p50 = float(reduced.get("rh_pct_p50") or rh_mean)
            rh_p90 = float(reduced.get("rh_pct_p90") or min(95.0, rh_mean + 1.28 * rh_std))

            def _approx_risk(rh_val: float, w_val: float) -> float:
                aridity = max(0.0, min(100.0, (55.0 - rh_val) / 47.0 * 100.0))
                wind_f = max(0.0, min(100.0, (w_val - 6.0) / 18.0 * 100.0))
                return round(max(4.0, min(92.0, 0.72 * aridity + 0.28 * wind_f)), 1)

            monthly[str(month)] = {
                "rh_mean": round(rh_mean, 2),
                "rh_std": round(rh_std, 2),
                "temp_mean": round(temp_mean, 2),
                "temp_std": round(temp_std, 2),
                "wind_mean": round(wind_mean, 2),
                "wind_std": round(wind_std, 2),
                "risk_p10": _approx_risk(rh_p90, max(5.0, wind_mean - wind_std)),
                "risk_p50": _approx_risk(rh_p50, wind_mean),
                "risk_p90": _approx_risk(rh_p10, wind_mean + wind_std),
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


def zscore(value: float | None, mean: float, std: float) -> float | None:
    if value is None or std <= 0 or math.isnan(value):
        return None
    return round((value - mean) / std, 2)
