"""Unit tests for all 4 climate-health risk modules (Harmattan, Wet-Bulb, Arbovirus, Smoke Basin)."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from hww_etl.config import load_config
from hww_etl.indices.arbovirus import score_lagged_rainfall, score_thermal_suitability
from hww_etl.indices.common import stull_wet_bulb_c
from hww_etl.indices.smoke_basin import score_fine_pm_smoke
from hww_etl.indices.wet_bulb import score_overnight_recovery, score_wet_bulb_peak
from hww_etl.models import validate_payload
from hww_etl.pipeline import run_pipeline


def test_stull_wet_bulb_physics_and_scoring() -> None:
    # Classic extreme humid-heat benchmark: 38°C at 65% RH -> Tw ~ 32°C
    tw_extreme = stull_wet_bulb_c(38.0, 65.0)
    assert 31.0 <= tw_extreme <= 33.5
    assert score_wet_bulb_peak(tw_extreme) >= 95.0
    assert score_overnight_recovery(30.0) > 85.0
    assert score_wet_bulb_peak(18.0) < 15.0


def test_arbovirus_unimodal_thermal_and_rainfall_curves() -> None:
    # Peaks near 28.5°C, drops at cold (<18°C) and extreme heat (>36°C)
    assert score_thermal_suitability(28.5) == 100.0
    assert score_thermal_suitability(16.0) < 10.0
    assert score_thermal_suitability(37.0) < 20.0
    # Penalizes both drought and extreme washout
    assert score_lagged_rainfall(120.0) >= 95.0
    assert score_lagged_rainfall(5.0) < 20.0
    assert score_lagged_rainfall(480.0) < 30.0


def test_smoke_basin_pm25_and_co_scoring() -> None:
    assert score_fine_pm_smoke(None, None) is None
    low = score_fine_pm_smoke(10.0, 220.0)
    severe = score_fine_pm_smoke(135.0, 1250.0)
    assert low is not None and low < 20.0
    assert severe is not None and severe > 85.0


def test_all_four_regions_generate_and_validate_end_to_end(tmp_path: Path) -> None:
    cfg = load_config()
    result = run_pipeline(
        cfg,
        output_dir=tmp_path,
        mock=True,
        local_only=True,
        reference_date=date(2026, 12, 24),
    )

    assert set(result["regions_processed"]) == {
        "sahel",
        "south-asia-heat",
        "tropical-arbovirus",
        "urban-smoke-basins",
    }

    manifest = json.loads((tmp_path / "v1" / "manifest.json").read_text(encoding="utf-8"))
    validate_payload(manifest, cfg.settings.schemas_dir / "manifest.schema.json")
    assert all(r["status"] == "active" for r in manifest["regions"])

    for region_id in result["regions_processed"]:
        summary = json.loads(
            (tmp_path / "v1" / "regions" / region_id / "summary.json").read_text(encoding="utf-8")
        )
        validate_payload(summary, cfg.settings.schemas_dir / "regional_summary.schema.json")
        assert len(summary["cities"]) == 5
        for city in summary["cities"]:
            assert len(city["current"]["components"]) == 4
            series = json.loads(
                (tmp_path / "v1" / "regions" / region_id / "series" / f"{city['slug']}_90d.json").read_text(
                    encoding="utf-8"
                )
            )
            validate_payload(series, cfg.settings.schemas_dir / "city_series.schema.json")
            assert len(series["points"]) == 90

            fc = [p for p in series["points"] if p["kind"] == "forecast"]
            assert len(fc) == 14
            if region_id in ("sahel", "urban-smoke-basins"):
                assert all(p["data_coverage"] == "full" for p in fc[:5])
                assert all(p["data_coverage"] == "met_only" for p in fc[5:])
            else:
                assert all(p["data_coverage"] == "full" for p in fc)
