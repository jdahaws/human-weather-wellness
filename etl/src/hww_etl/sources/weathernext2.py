"""Pluggable WeatherNext 2 15-day probabilistic ensemble exceedance adapter.

WeatherNext 2 provides meteorological ensemble fields (temperature, humidity, 10m wind,
precipitation, pressure) — not aerosols/PM. Exceedance odds adapt to each region's
primary meteorological threshold (RH < 20%, Wet-Bulb >= 28°C, Optimal Aedes Thermal Window,
or Calm Air Stagnation < 7 km/h).
"""

from __future__ import annotations

import hashlib
from datetime import date
from typing import Any

from hww_etl.config import CityConfig, RegionConfig, RuntimeSettings
from hww_etl.models import DailyObservation


class WeatherNext2Adapter:
    """Optional probabilistic ensemble adapter with clean disabled/mock/GEE modes."""

    def __init__(self, settings: RuntimeSettings, *, mock_mode: bool = False) -> None:
        self.settings = settings
        self.mock_mode = mock_mode

    @property
    def is_enabled(self) -> bool:
        return self.mock_mode or self.settings.weathernext2_enabled

    def feed_status_entry(self, checked_at_utc: str) -> dict[str, Any]:
        if self.mock_mode:
            return {
                "status": "mock",
                "checked_at_utc": checked_at_utc,
                "detail": "Synthetic 15-day meteorological ensemble exceedance odds across all active regions.",
            }
        if not self.settings.weathernext2_enabled:
            return {
                "status": "disabled",
                "checked_at_utc": checked_at_utc,
                "detail": "Set WEATHERNEXT2_ENABLED=true in .env with GEE/BigQuery access to enable.",
            }
        return {
            "status": "ok",
            "checked_at_utc": checked_at_utc,
            "detail": f"Active via {self.settings.weathernext2_source} ({self.settings.weathernext2_gee_collection}).",
        }

    def get_exceedance(
        self,
        region: RegionConfig,
        city: CityConfig,
        reference_date: date,
        forecast_obs: list[DailyObservation],
    ) -> dict[str, Any]:
        """Compute or estimate 7/10/14-day meteorological exceedance odds for a city."""
        if self.mock_mode:
            return self._mock_exceedance(region, city, reference_date, forecast_obs)

        if not self.settings.weathernext2_enabled:
            return {
                "source": "WeatherNext 2 (disabled)",
                "available": False,
                "primary_label": "14d Exceedance Odds",
                "prob_primary_7d": None,
                "prob_primary_10d": None,
                "prob_primary_14d": None,
                "prob_rh_below_20_7d": None,
                "prob_rh_below_20_10d": None,
                "prob_rh_below_20_14d": None,
                "prob_harmattan_wind_7d": None,
                "prob_harmattan_wind_14d": None,
                "note": "Optional adapter disabled. Enable WEATHERNEXT2_ENABLED=true to pull 15-day ensemble exceedance probabilities.",
            }

        return self._gee_exceedance(region, city, reference_date)

    def _mock_exceedance(
        self,
        region: RegionConfig,
        city: CityConfig,
        reference_date: date,
        forecast_obs: list[DailyObservation],
    ) -> dict[str, Any]:
        seed_int = int(
            hashlib.sha256(f"{region.id}:{city.slug}:{reference_date.isoformat()}".encode()).hexdigest()[:8],
            16,
        )
        jitter = ((seed_int % 11) - 5) / 100.0

        def clamp_p(val: float) -> float:
            return round(max(0.05, min(0.98, val)), 2)

        if region.index_module == "wet_bulb_v1":
            def prob_tw(days: int) -> float:
                vals = [o.wet_bulb_max_c for o in forecast_obs[:days] if o.wet_bulb_max_c is not None]
                if not vals:
                    return 0.35
                hot = sum(1 for v in vals if v >= 27.5)
                peak = max(vals)
                return clamp_p(0.14 + 0.14 * min(hot, 5) + (0.20 if peak >= 29.5 else 0.0) + jitter)

            p7, p10, p14 = prob_tw(7), 0.0, 0.0
            p10 = max(p7, prob_tw(10))
            p14 = max(p10, prob_tw(14))
            return {
                "source": "WeatherNext 2 (mock)",
                "available": True,
                "primary_label": "14d Tw ≥ 27.5°C Odds",
                "prob_primary_7d": p7,
                "prob_primary_10d": p10,
                "prob_primary_14d": p14,
                "prob_rh_below_20_7d": None,
                "prob_rh_below_20_10d": None,
                "prob_rh_below_20_14d": None,
                "prob_harmattan_wind_7d": None,
                "prob_harmattan_wind_14d": None,
                "note": "Ensemble probability of daily max Stull wet-bulb temperature exceeding 27.5°C.",
            }

        if region.index_module == "arbovirus_v1":
            def prob_vec(days: int) -> float:
                subset = forecast_obs[:days]
                if not subset:
                    return 0.4
                opt = sum(
                    1
                    for o in subset
                    if o.effective_temp_mean_c is not None
                    and 25.0 <= o.effective_temp_mean_c <= 32.0
                    and (o.rh_mean_pct or 0.0) >= 68.0
                )
                return clamp_p(0.18 + 0.11 * min(opt, 7) + jitter)

            p7 = prob_vec(7)
            p10 = max(p7, prob_vec(10))
            p14 = max(p10, prob_vec(14))
            return {
                "source": "WeatherNext 2 (mock)",
                "available": True,
                "primary_label": "14d Aedes Window Odds",
                "prob_primary_7d": p7,
                "prob_primary_10d": p10,
                "prob_primary_14d": p14,
                "prob_rh_below_20_7d": None,
                "prob_rh_below_20_10d": None,
                "prob_rh_below_20_14d": None,
                "prob_harmattan_wind_7d": None,
                "prob_harmattan_wind_14d": None,
                "note": "Ensemble probability of sustained 25–32°C + RH ≥ 68% vector suitability window.",
            }

        if region.index_module == "smoke_basin_v1":
            def prob_stag(days: int) -> float:
                subset = forecast_obs[:days]
                if not subset:
                    return 0.4
                calm = sum(
                    1
                    for o in subset
                    if (o.wind_speed_mean_kmh or 99.0) <= 7.5 and (o.precip_sum_mm or 0.0) < 2.0
                )
                return clamp_p(0.16 + 0.12 * min(calm, 6) + jitter)

            p7 = prob_stag(7)
            p10 = max(p7, prob_stag(10))
            p14 = max(p10, prob_stag(14))
            return {
                "source": "WeatherNext 2 (mock)",
                "available": True,
                "primary_label": "14d Stagnation Odds",
                "prob_primary_7d": p7,
                "prob_primary_10d": p10,
                "prob_primary_14d": p14,
                "prob_rh_below_20_7d": None,
                "prob_rh_below_20_10d": None,
                "prob_rh_below_20_14d": None,
                "prob_harmattan_wind_7d": None,
                "prob_harmattan_wind_14d": None,
                "note": "Ensemble probability of dry calm-air basin stagnation (wind ≤ 7.5 km/h, no washout).",
            }

        # Default: Harmattan (sahel)
        def window_prob_rh(days: int) -> float:
            subset = [o.rh_min_pct for o in forecast_obs[:days] if o.rh_min_pct is not None]
            if not subset:
                return 0.5
            min_rh = min(subset)
            dry_days = sum(1 for v in subset if v < 20.0)
            base = 0.20 + 0.14 * min(dry_days, 5) + (0.18 if min_rh < 14.0 else 0.0)
            return clamp_p(base + jitter)

        def window_prob_wind(days: int) -> float:
            subset = [o.harmattan_wind_hours for o in forecast_obs[:days] if o.harmattan_wind_hours is not None]
            if not subset:
                return 0.5
            strong_days = sum(1 for h in subset if h >= 12)
            base = 0.22 + 0.12 * min(strong_days, 6)
            return clamp_p(base - jitter * 0.5)

        p7 = window_prob_rh(7)
        p10 = max(p7, window_prob_rh(10))
        p14 = max(p10, window_prob_rh(14))
        w7 = window_prob_wind(7)
        w14 = max(w7, window_prob_wind(14))

        return {
            "source": "WeatherNext 2 (mock)",
            "available": True,
            "primary_label": "14d RH <20% Odds",
            "prob_primary_7d": p7,
            "prob_primary_10d": p10,
            "prob_primary_14d": p14,
            "prob_rh_below_20_7d": p7,
            "prob_rh_below_20_10d": p10,
            "prob_rh_below_20_14d": p14,
            "prob_harmattan_wind_7d": w7,
            "prob_harmattan_wind_14d": w14,
            "note": "Meteorological ensemble exceedance odds (WeatherNext 2 outputs wind/RH/temp; aerosols/PM10 come from CAMS days 1-5).",
        }

    def _gee_exceedance(
        self,
        region: RegionConfig,
        city: CityConfig,
        reference_date: date,
    ) -> dict[str, Any]:
        """Query WeatherNext 2 ensemble collection in Google Earth Engine when enabled."""
        _ = (region, city, reference_date)
        try:
            import ee  # type: ignore[import-not-found]
        except ImportError:
            return {
                "source": "WeatherNext 2 (GEE)",
                "available": False,
                "primary_label": "14d Exceedance Odds",
                "prob_primary_7d": None,
                "prob_primary_10d": None,
                "prob_primary_14d": None,
                "prob_rh_below_20_7d": None,
                "prob_rh_below_20_10d": None,
                "prob_rh_below_20_14d": None,
                "prob_harmattan_wind_7d": None,
                "prob_harmattan_wind_14d": None,
                "note": "earthengine-api not installed; run `uv sync --extra gee`.",
            }

        try:
            ee.Initialize(project=self.settings.gee_project_id)
            col = ee.ImageCollection(self.settings.weathernext2_gee_collection).filterDate(
                reference_date.isoformat()
            )
            count = int(col.size().getInfo())
            return {
                "source": "WeatherNext 2 (GEE)",
                "available": False,
                "primary_label": "14d Exceedance Odds",
                "prob_primary_7d": None,
                "prob_primary_10d": None,
                "prob_primary_14d": None,
                "prob_rh_below_20_7d": None,
                "prob_rh_below_20_10d": None,
                "prob_rh_below_20_14d": None,
                "prob_harmattan_wind_7d": None,
                "prob_harmattan_wind_14d": None,
                "note": f"Found {count} WeatherNext 2 images; configure band mapping for your provisioned GEE asset.",
            }
        except Exception as exc:  # noqa: BLE001
            return {
                "source": "WeatherNext 2 (GEE)",
                "available": False,
                "primary_label": "14d Exceedance Odds",
                "prob_primary_7d": None,
                "prob_primary_10d": None,
                "prob_primary_14d": None,
                "prob_rh_below_20_7d": None,
                "prob_rh_below_20_10d": None,
                "prob_rh_below_20_14d": None,
                "prob_harmattan_wind_7d": None,
                "prob_harmattan_wind_14d": None,
                "note": f"WeatherNext 2 unavailable: {exc}",
            }
