"""Pluggable region index registry supporting all 4 active climate-health modules."""

from __future__ import annotations

from collections.abc import Callable
from datetime import date
from typing import Any

from hww_etl.config import CityConfig, RegionConfig
from hww_etl.indices.arbovirus import score_arbovirus_city
from hww_etl.indices.common import ScoredCityOutput
from hww_etl.indices.harmattan import score_harmattan_city
from hww_etl.indices.smoke_basin import score_smoke_basin_city
from hww_etl.indices.wet_bulb import score_wet_bulb_city
from hww_etl.models import DailyObservation
from hww_etl.sources.gee_era5 import BaselineStore

CityScorer = Callable[
    [RegionConfig, CityConfig, list[DailyObservation], BaselineStore, date, dict[str, Any] | None],
    ScoredCityOutput,
]

_REGISTRY: dict[str, CityScorer] = {
    "harmattan_v1": score_harmattan_city,
    "wet_bulb_v1": score_wet_bulb_city,
    "arbovirus_v1": score_arbovirus_city,
    "smoke_basin_v1": score_smoke_basin_city,
}


def get_city_scorer(index_module: str) -> CityScorer:
    scorer = _REGISTRY.get(index_module)
    if scorer is None:
        supported = ", ".join(sorted(_REGISTRY.keys()))
        raise NotImplementedError(
            f"Index module {index_module!r} is not implemented yet. Active modules: {supported}"
        )
    return scorer
