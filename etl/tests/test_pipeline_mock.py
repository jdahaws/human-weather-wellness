"""End-to-end mock ETL pipeline tests including JSON Schema and rolling cache checks."""

from __future__ import annotations

import csv
import json
from datetime import date
from pathlib import Path

from hww_etl.config import load_config
from hww_etl.models import DailyObservation, validate_payload
from hww_etl.pipeline import run_pipeline
from hww_etl.storage.state_cache import RollingStateCache


def test_mock_pipeline_generates_valid_artifacts(tmp_path: Path) -> None:
    cfg = load_config()
    result = run_pipeline(
        cfg,
        output_dir=tmp_path,
        mock=True,
        local_only=True,
        reference_date=date(2026, 12, 24),
    )

    assert result["mode"] == "mock"
    assert result["uploaded_count"] == 0

    manifest_path = tmp_path / "v1" / "manifest.json"
    summary_path = tmp_path / "v1" / "regions" / "sahel" / "summary.json"
    archive_path = tmp_path / "v1" / "regions" / "sahel" / "archive" / "2026-12-24.csv"

    assert manifest_path.exists()
    assert summary_path.exists()
    assert archive_path.exists()

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    summary = json.loads(summary_path.read_text(encoding="utf-8"))

    validate_payload(manifest, cfg.settings.schemas_dir / "manifest.schema.json")
    validate_payload(summary, cfg.settings.schemas_dir / "regional_summary.schema.json")

    assert manifest["attribution"]["non_commercial"] is True
    assert "CC BY 4.0" in manifest["attribution"]["open_meteo"]
    assert len(summary["cities"]) == 5

    # Verify every city has a 90d series with full days 1-5 and met_only days 6-14
    for city in summary["cities"]:
        series_path = tmp_path / "v1" / "regions" / "sahel" / "series" / f"{city['slug']}_90d.json"
        assert series_path.exists()
        series = json.loads(series_path.read_text(encoding="utf-8"))
        validate_payload(series, cfg.settings.schemas_dir / "city_series.schema.json")
        assert len(series["points"]) == 90

        forecast_pts = [p for p in series["points"] if p["kind"] == "forecast"]
        assert len(forecast_pts) == 14
        assert all(p["data_coverage"] == "full" for p in forecast_pts[:5])
        assert all(p["data_coverage"] == "met_only" for p in forecast_pts[5:])

    # Verify CSV archive has 5 city rows
    with archive_path.open("r", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    assert len(rows) == 5


def test_rolling_state_cache_preserves_history_and_aerosols(tmp_path: Path) -> None:
    cache = RollingStateCache(tmp_path)
    day1 = DailyObservation(
        date="2026-12-20",
        kind="observed",
        rh_min_pct=15.0,
        pm10_mean_ugm3=210.0,
        dust_mean_ugm3=230.0,
    )
    cache.merge_and_save("sahel", "niamey", [day1], date(2026, 12, 20))

    # Next day, suppose AQ call degraded for 2026-12-20 and only returned weather
    day1_degraded = DailyObservation(date="2026-12-20", kind="observed", rh_min_pct=15.2)
    day2 = DailyObservation(date="2026-12-21", kind="observed", rh_min_pct=12.0, pm10_mean_ugm3=250.0)
    merged = cache.merge_and_save("sahel", "niamey", [day1_degraded, day2], date(2026, 12, 21))

    by_date = {r.date: r for r in merged}
    assert by_date["2026-12-20"].pm10_mean_ugm3 == 210.0
    assert by_date["2026-12-21"].pm10_mean_ugm3 == 250.0
