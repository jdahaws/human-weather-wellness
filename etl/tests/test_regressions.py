"""Regression tests for data-honesty and safe-daily-run behaviour."""

from __future__ import annotations

import dataclasses
import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

import hww_etl.pipeline as pipeline
from hww_etl.config import AppConfig, load_config
from hww_etl.indices.arbovirus import _describe_rain, _describe_temp, sum_precip_14d
from hww_etl.indices.common import build_trend, fill_calendar_gaps
from hww_etl.indices.registry import get_city_scorer
from hww_etl.models import DailyObservation
from hww_etl.sources.era5_baselines import (
    MEASURED_MODE,
    BaselineStore,
    build_monthly_climatology,
    compare_to_normal,
    normal_text,
)
from hww_etl.sources.mock_generator import generate_mock_city_series
from hww_etl.sources.open_meteo import AIR_QUALITY_API_URL, OpenMeteoClient
from hww_etl.storage.r2_uploader import upload_directory_to_r2
from hww_etl.storage.state_cache import RollingStateCache

REF = date(2026, 12, 24)
REGION_IDS = ["sahel", "south-asia-heat", "tropical-arbovirus", "urban-smoke-basins"]


@pytest.fixture
def cfg(tmp_path: Path) -> AppConfig:
    base = load_config()
    return dataclasses.replace(
        base, settings=dataclasses.replace(base.settings, state_dir=tmp_path / "state")
    )


def _today() -> date:
    return datetime.now(UTC).date()


def _score(cfg: AppConfig, region_id: str, obs: list[DailyObservation], ref: date = REF) -> Any:
    region = cfg.get_region(region_id)
    return get_city_scorer(region.index_module)(region, region.cities[0], obs, BaselineStore({}), ref)


def _mock_obs(cfg: AppConfig, region_id: str, ref: date = REF) -> list[DailyObservation]:
    region = cfg.get_region(region_id)
    return generate_mock_city_series(region.cities[0], ref, region=region, history_days=90)


def _patch_fetch(monkeypatch: pytest.MonkeyPatch, cfg: AppConfig, down: set[str]) -> None:
    def fetch(self: Any, city: Any, ref: date, **kwargs: Any) -> Any:
        if city.slug in down or "*" in down:
            raise RuntimeError("502")
        region = next(r for r in cfg.regions if city in r.cities)
        records = generate_mock_city_series(city, ref, region=region, history_days=90)
        return records, {"weather": "ok", "air_quality": "ok"}

    monkeypatch.setattr(OpenMeteoClient, "fetch_city_daily", fetch)


def _summary(out: Path, region_id: str) -> dict[str, Any]:
    return json.loads((out / "v1" / "regions" / region_id / "summary.json").read_text(encoding="utf-8"))


def _manifest(out: Path) -> dict[str, Any]:
    return json.loads((out / "v1" / "manifest.json").read_text(encoding="utf-8"))


# --- Missing data is never low risk -------------------------------------------------------


@pytest.mark.parametrize("region_id", REGION_IDS)
def test_all_null_inputs_are_unavailable_not_low(cfg: AppConfig, region_id: str) -> None:
    current = _score(cfg, region_id, [DailyObservation(REF.isoformat(), "observed")]).summary["current"]
    assert current["risk_score"] is None
    assert current["tier"] is None
    assert current["data_coverage"] == "unavailable"
    assert current["data_status"] == "unavailable"
    assert current["metrics"]["streak_days"] is None


@pytest.mark.parametrize(
    ("region_id", "field"),
    [
        ("sahel", "wind_speed_mean_kmh"),
        ("south-asia-heat", "temp_min_c"),
        ("tropical-arbovirus", "rh_mean_pct"),
        ("urban-smoke-basins", "precip_sum_mm"),
    ],
)
def test_one_missing_input_falls_back_to_yesterday_marked_stale(cfg: AppConfig, region_id: str, field: str) -> None:
    obs = _mock_obs(cfg, region_id)
    setattr(next(o for o in obs if o.date == REF.isoformat()), field, None)
    summary = _score(cfg, region_id, obs).summary
    assert summary["current"]["data_status"] == "stale"
    assert summary["current"]["date"] == (REF - timedelta(days=1)).isoformat()
    assert summary["trend_10d"] is None


def test_calendar_gaps_break_windows() -> None:
    obs = [DailyObservation((REF - timedelta(days=i)).isoformat(), "observed", precip_sum_mm=2.0) for i in range(15) if i != 5]
    filled = fill_calendar_gaps(obs, REF)
    assert len(filled) == 15
    assert sum_precip_14d(filled[-14:]) is None
    assert sum_precip_14d([o for o in filled if o.precip_sum_mm is not None][:14]) == 28.0


# --- Trends, drivers, climatology ---------------------------------------------------------


def _day(offset: int, score: float, coverage: str) -> dict[str, Any]:
    dt = REF + timedelta(days=offset)
    return {"dt": dt, "obs": DailyObservation(dt.isoformat(), "x"), "risk_score": score, "data_coverage": coverage}


def test_trend_ignores_days_scored_with_another_formula() -> None:
    outlook = [_day(i, 50.0, "full") for i in range(1, 6)] + [_day(i, 85.0, "met_only") for i in range(6, 15)]
    trend = build_trend(_day(0, 50.0, "full"), outlook, REF)
    assert trend is not None
    assert (trend["direction"], trend["days_compared"], trend["peak_score"]) == ("steady", 5, 50.0)
    assert build_trend(_day(0, 50.0, "full"), outlook[4:], REF) is None


def test_heat_trend_ignores_uv_forecast_ending(cfg: AppConfig) -> None:
    steady = {"temp_min_c": 28.0, "temp_max_c": 40.0, "temp_mean_c": 34.0, "rh_mean_pct": 50.0, "wet_bulb_max_c": 28.0}
    obs = [
        DailyObservation((REF + timedelta(days=i)).isoformat(), "x", uv_index_max=3.0 if i <= 4 else None, **steady)
        for i in range(-10, 15)
    ]
    assert _score(cfg, "south-asia-heat", obs).summary["trend_10d"]["delta_points"] == 0.0


def test_arbovirus_driver_text_matches_the_numbers() -> None:
    assert "below" in _describe_temp(22.7)
    assert "within" in _describe_temp(28.0)
    assert "above" in _describe_temp(32.5)
    assert "below" in _describe_rain(10)
    assert "above" in _describe_rain(300)


def _baseline(mode: str = MEASURED_MODE, **values: float | None) -> BaselineStore:
    month = {"rh_mean": 20.0, "rh_std": 5.0, "temp_mean": 25.0, "temp_std": 2.0, **values}
    return BaselineStore({"mode": mode, "cities": {"niamey": {"monthly": {str(m): month for m in range(1, 13)}}}})


def test_only_measured_baselines_are_published() -> None:
    assert _baseline("seeded_climatology").for_date("niamey", REF).rh_mean is None
    assert _baseline().for_date("niamey", REF).rh_mean == 20.0
    assert _baseline().for_date("niamey", REF).risk_p10 is None


def _overlap(feed_shift: dict[int, float]) -> tuple[Any, Any, Any]:
    """30 years of climate, then four overlap years whose feed differs by `feed_shift[year]`."""

    def days(first: int, last: int) -> dict[str, tuple[float, float]]:
        start = date(first, 1, 1)
        count = (date(last + 1, 1, 1) - start).days
        return {(start + timedelta(days=i)).isoformat(): (20.0 + (i % 5), 50.0 + (i % 5) * 4) for i in range(count)}

    era5 = days(2022, 2025)
    feed = {d: (t, rh + feed_shift[int(d[:4])]) for d, (t, rh) in era5.items()}
    return days(1991, 2020), era5, feed


def test_normals_are_shifted_onto_the_feed_scale() -> None:
    jan = build_monthly_climatology(*_overlap(dict.fromkeys(range(2022, 2026), -13.0)))["1"]
    assert jan["rh_feed_offset"] == -13.0
    assert jan["rh_mean"] == pytest.approx(45.0, abs=0.1)
    assert (jan["temp_feed_offset"], jan["temp_mean"]) == (0.0, pytest.approx(22.0, abs=0.1))


def test_unstable_feed_difference_leaves_normal_blank() -> None:
    jan = build_monthly_climatology(*_overlap({2022: -15.0, 2023: 0.0, 2024: 15.0, 2025: 0.0}))["1"]
    assert jan["rh_mean"] is None and jan["rh_feed_offset"] is None
    assert jan["temp_mean"] is not None


def test_comparison_wording_and_missing_values() -> None:
    clim = _baseline().for_date("niamey", REF)
    result = compare_to_normal(29.5, 14.0, clim)
    assert (result["temp_departure_c"], result["temp_comparison"]) == (4.5, "much warmer than normal")
    assert (result["rh_departure_pts"], result["rh_comparison"]) == (-6.0, "drier than normal")
    text = normal_text("Niamey, Niger", REF, 29.5, 14.0, result)
    assert text is not None and "4.5°C above the usual 25.0°C" in text and "6 points below the usual 20%" in text
    assert compare_to_normal(25.5, None, clim)["temp_comparison"] == "near normal"

    partial = compare_to_normal(29.5, 14.0, _baseline(rh_mean=None).for_date("niamey", REF))
    text = normal_text("Niamey, Niger", REF, 29.5, 14.0, partial)
    assert partial["rh_comparison"] is None and text is not None and "humidity" not in text

    none = compare_to_normal(29.5, 14.0, BaselineStore({}).for_date("niamey", REF))
    assert set(none.values()) == {None}
    assert normal_text("Niamey, Niger", REF, 29.5, 14.0, none) is None


def test_committed_baselines_cover_every_city(cfg: AppConfig) -> None:
    for region in cfg.active_regions():
        assert region.baseline_file
        store = BaselineStore.from_file(cfg.settings.repo_root / region.baseline_file)
        assert store.is_measured
        for city in region.cities:
            months = [store.for_date(city.slug, date(2026, m, 15)) for m in range(1, 13)]
            assert any(m.temp_mean is not None for m in months), city.slug


# --- Open-Meteo request window and daily rollups ------------------------------------------


def test_open_meteo_requests_extra_day_and_drops_sparse_days(monkeypatch: pytest.MonkeyPatch, cfg: AppConfig) -> None:
    calls: dict[str, dict[str, Any]] = {}

    def get_json(self: Any, url: str, params: dict[str, Any]) -> dict[str, Any]:
        calls[url] = params
        if url == AIR_QUALITY_API_URL:
            return {"hourly": {"time": [f"2026-12-24T{h:02d}:00" for h in range(6)], "pm10": [500.0] * 6}}
        return {
            "hourly": {
                "time": [f"2026-12-24T{h:02d}:00" for h in range(24)],
                "temperature_2m": [20.0] * 24,
                "relative_humidity_2m": [50.0] * 24,
            }
        }

    monkeypatch.setattr(OpenMeteoClient, "_get_json", get_json)
    with OpenMeteoClient() as client:
        records, _ = client.fetch_city_daily(cfg.get_region("sahel").cities[0], REF, forecast_days=14, aq_forecast_days=5)
    forecast_days = {url: p["forecast_days"] for url, p in calls.items()}
    assert forecast_days.pop(AIR_QUALITY_API_URL) == 6
    assert list(forecast_days.values()) == [15]
    assert records[0].temp_mean_c == 20.0
    assert records[0].pm10_mean_ugm3 is None


# --- Safe daily runs ----------------------------------------------------------------------


def test_cache_keeps_co_when_air_quality_fails(tmp_path: Path) -> None:
    cache = RollingStateCache(tmp_path)
    cache.merge_and_save("r", "c", [DailyObservation("2026-12-23", "observed", co_mean_ugm3=900.0)], REF)
    merged = cache.merge_and_save("r", "c", [DailyObservation("2026-12-23", "observed", rh_min_pct=40.0)], REF)
    assert (merged[0].co_mean_ugm3, merged[0].rh_min_pct) == (900.0, 40.0)


def test_one_city_outage_uses_cache_and_publishes_the_rest(
    monkeypatch: pytest.MonkeyPatch, cfg: AppConfig, tmp_path: Path
) -> None:
    region = cfg.get_region("urban-smoke-basins")
    hanoi = next(c for c in region.cities if c.slug == "hanoi")
    yesterday = _today() - timedelta(days=1)
    RollingStateCache(cfg.settings.state_dir).merge_and_save(
        region.id, "hanoi", generate_mock_city_series(hanoi, yesterday, region=region), yesterday
    )
    _patch_fetch(monkeypatch, cfg, {"hanoi", "niamey"})
    out = tmp_path / "out"
    result = pipeline.run_pipeline(cfg, output_dir=out, local_only=True)

    assert sorted(result["weather_failures"]) == ["sahel/niamey", "urban-smoke-basins/hanoi"]
    smoke = {c["slug"]: c["current"] for c in _summary(out, "urban-smoke-basins")["cities"]}
    assert smoke["hanoi"]["data_status"] == "stale"
    assert smoke["kathmandu"]["data_status"] == "ok"
    sahel = _summary(out, "sahel")
    assert sahel["cities"][-1]["slug"] == "niamey"
    assert sahel["cities"][-1]["current"]["risk_score"] is None
    assert sahel["regional_overview"]["mean_score"] > 0
    assert _manifest(out)["feed_status"]["open_meteo_forecast"]["status"] == "degraded"


def test_total_outage_publishes_nothing(monkeypatch: pytest.MonkeyPatch, cfg: AppConfig, tmp_path: Path) -> None:
    _patch_fetch(monkeypatch, cfg, {"*"})
    with pytest.raises(RuntimeError, match="Every weather fetch failed"):
        pipeline.run_pipeline(cfg, output_dir=tmp_path / "out", local_only=True)
    assert not (tmp_path / "out" / "v1" / "manifest.json").exists()


def test_mock_and_backfill_never_upload(monkeypatch: pytest.MonkeyPatch, cfg: AppConfig, tmp_path: Path) -> None:
    uploads: list[Path] = []
    monkeypatch.setattr(pipeline, "upload_directory_to_r2", lambda out, settings: uploads.append(out) or [])
    _patch_fetch(monkeypatch, cfg, set())
    today = _today()

    pipeline.run_pipeline(cfg, output_dir=tmp_path / "mock", mock=True)
    pipeline.run_pipeline(cfg, output_dir=tmp_path / "old", reference_date=today - timedelta(days=5))
    assert uploads == []
    pipeline.run_pipeline(cfg, output_dir=tmp_path / "live")
    assert uploads == [tmp_path / "live"]

    with pytest.raises(ValueError, match="already holds mock data"):
        pipeline.run_pipeline(cfg, output_dir=tmp_path / "mock")
    with pytest.raises(RuntimeError, match="Refusing to upload"):
        upload_directory_to_r2(tmp_path / "mock", cfg.settings)


def test_date_override_protects_cache(monkeypatch: pytest.MonkeyPatch, cfg: AppConfig, tmp_path: Path) -> None:
    _patch_fetch(monkeypatch, cfg, set())
    today = _today()
    pipeline.run_pipeline(cfg, output_dir=tmp_path / "live", local_only=True)
    cache = RollingStateCache(cfg.settings.state_dir)
    before = cache.load_observed("sahel", "niamey")
    pipeline.run_pipeline(cfg, output_dir=tmp_path / "old", reference_date=today - timedelta(days=10))
    assert cache.load_observed("sahel", "niamey") == before

    with pytest.raises(ValueError, match="future"):
        pipeline.run_pipeline(cfg, output_dir=tmp_path / "f", reference_date=today + timedelta(days=3))
    with pytest.raises(ValueError, match="dist-data"):
        pipeline.run_pipeline(
            cfg, output_dir=cfg.settings.repo_root / "dist-data", reference_date=today - timedelta(days=1)
        )


def test_single_region_run_does_not_mark_others_fresh(cfg: AppConfig, tmp_path: Path) -> None:
    pipeline.run_pipeline(cfg, output_dir=tmp_path, mock=True, reference_date=REF)
    path = tmp_path / "v1" / "manifest.json"
    manifest = _manifest(tmp_path)
    old = "2026-12-01T06:15:00Z"
    manifest["last_updated_utc"] = old
    for region in manifest["regions"]:
        region["last_updated_utc"] = old
    path.write_text(json.dumps(manifest), encoding="utf-8")

    pipeline.run_pipeline(cfg, output_dir=tmp_path, mock=True, region_filter="sahel", reference_date=REF)
    after = _manifest(tmp_path)
    updated = {r["id"]: r["last_updated_utc"] for r in after["regions"]}
    assert updated["sahel"] > old
    assert updated["south-asia-heat"] == old
    assert after["last_updated_utc"] == old


def test_overview_sentences_name_dates_and_never_hide_missing_data() -> None:
    from hww_etl.pressure import city_text, region_text

    def city(name, score, tier, status="ok", trend=None):
        current = {"risk_score": score, "tier": tier, "date": "2026-12-24", "data_status": status}
        return {"name": name, "country": "X", "current": current, "trend_10d": trend}

    rising = {"direction": "rising", "days_compared": 4, "peak_score": 81.2, "peak_date": "2026-12-26"}
    kano = city("Kano", 70.0, "High", trend=rising)
    assert city_text("Humid heat", kano) == (
        "Kano, X: humid heat scored 70/100 (High) on Dec 24, rising to about 81 around Dec 26."
    )
    assert "scored 90/100 (Very favorable)" in city_text("Mosquito-friendly weather", city("Manaus", 90, "Extreme"))
    assert "scored 7/100" in city_text("Humid heat", city("Dhaka", 6.5, "Low"))
    missing = city("Gao", None, None, "unavailable")
    assert "no current data" in city_text("Humid heat", missing)
    stale = city("Mopti", 95.0, "Extreme", "stale")
    text = region_text("Humid heat", "2026-12-24", [stale, kano, missing])
    assert text.startswith("1 of 1 cities with data scored High or Extreme on Dec 24. Kano was highest at 70/100")
    calm = city("Lagos", 90.0, "Extreme")
    assert region_text("Humid heat", "2026-12-24", [calm, kano]) == (
        "All 2 cities scored High or Extreme on Dec 24. Lagos was highest at 90/100. "
        "Kano is forecast to rise from 70 to about 81 around Dec 26."
    )
    assert region_text("Humid heat", "2026-12-24", [missing]) == "No current data for Dec 24."
