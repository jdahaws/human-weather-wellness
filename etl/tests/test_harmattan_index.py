"""Unit tests for Harmattan Health Risk Index scoring and persistence logic."""

from __future__ import annotations

from datetime import date

from hww_etl.config import load_config
from hww_etl.indices.harmattan import (
    score_aridity_rh,
    score_diurnal_swing,
    score_dust_pm,
    score_harmattan_city,
    score_wind_persistence,
    tier_for_score,
)
from hww_etl.models import DailyObservation
from hww_etl.sources.era5_baselines import BaselineStore


def test_aridity_rh_inflection_thresholds() -> None:
    assert score_aridity_rh(70.0, 72.0) == 0.0
    low_rh = score_aridity_rh(18.0, 24.0)
    severe_rh = score_aridity_rh(8.0, 13.0)
    assert 40.0 < low_rh < 75.0
    assert severe_rh > 85.0


def test_dust_pm_handles_full_and_missing() -> None:
    assert score_dust_pm(None, None, None) is None
    moderate = score_dust_pm(110.0, 38.0, 120.0)
    extreme = score_dust_pm(330.0, 125.0, 390.0)
    assert moderate is not None and 40.0 < moderate < 65.0
    assert extreme is not None and extreme > 90.0


def test_wind_persistence_increases_with_consecutive_days() -> None:
    single = DailyObservation(
        date="2026-12-20", kind="observed", wind_speed_mean_kmh=22.0, harmattan_wind_hours=18
    )
    score_1d, consec_1d = score_wind_persistence(single, [single])

    streak = [
        DailyObservation(
            date=f"2026-12-{16 + i:02d}",
            kind="observed",
            wind_speed_mean_kmh=22.0,
            harmattan_wind_hours=18,
        )
        for i in range(5)
    ]
    score_5d, consec_5d = score_wind_persistence(streak[-1], streak)

    assert consec_1d == 1
    assert consec_5d == 5
    assert score_5d > score_1d


def test_full_vs_met_only_coverage_transition() -> None:
    cfg = load_config()
    region = cfg.get_region("sahel")
    city = region.cities[0]
    baselines = BaselineStore.from_file(cfg.settings.repo_root / region.baseline_file)  # type: ignore[operator]

    obs = [
        DailyObservation(
            date="2026-12-24",
            kind="observed",
            rh_min_pct=11.0,
            rh_mean_pct=16.0,
            temp_min_c=16.0,
            temp_max_c=34.0,
            wind_speed_mean_kmh=21.0,
            wind_dir_dominant_deg=42.0,
            harmattan_wind_hours=19,
            pm10_mean_ugm3=240.0,
            pm10_max_ugm3=310.0,
            pm25_mean_ugm3=75.0,
            dust_mean_ugm3=260.0,
            dust_max_ugm3=340.0,
            uv_index_max=8.5,
        ),
        DailyObservation(
            date="2026-12-25",
            kind="forecast",
            rh_min_pct=12.0,
            rh_mean_pct=17.0,
            temp_min_c=16.5,
            temp_max_c=34.0,
            wind_speed_mean_kmh=20.0,
            wind_dir_dominant_deg=40.0,
            harmattan_wind_hours=18,
            pm10_mean_ugm3=None,
            pm25_mean_ugm3=None,
            dust_mean_ugm3=None,
        ),
    ]

    out = score_harmattan_city(region, city, obs, baselines, date(2026, 12, 24))
    assert out.summary["current"]["data_coverage"] == "full"
    assert out.summary["current"]["tier"] in ("High", "Extreme")
    assert out.summary["outlook_14d"][0]["data_coverage"] == "met_only"
    assert tier_for_score(10.0) == "Low"
    assert tier_for_score(82.0) == "Extreme"
    assert score_diurnal_swing(18.0) > 75.0
