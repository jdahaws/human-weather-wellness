"""Typed daily observation/forecast records and JSON Schema validation helpers."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker


@dataclass
class DailyObservation:
    """UTC daily atmospheric & aerosol rollup for a single city and calendar date."""

    date: str  # YYYY-MM-DD (UTC)
    kind: str  # "observed" | "forecast"
    rh_min_pct: float | None = None
    rh_mean_pct: float | None = None
    temp_min_c: float | None = None
    temp_max_c: float | None = None
    temp_mean_c: float | None = None
    wet_bulb_max_c: float | None = None
    wet_bulb_mean_c: float | None = None
    precip_sum_mm: float | None = None
    wind_speed_mean_kmh: float | None = None
    wind_dir_dominant_deg: float | None = None
    harmattan_wind_hours: int | None = None
    pm10_mean_ugm3: float | None = None
    pm10_max_ugm3: float | None = None
    pm25_mean_ugm3: float | None = None
    dust_mean_ugm3: float | None = None
    dust_max_ugm3: float | None = None
    co_mean_ugm3: float | None = None
    uv_index_max: float | None = None

    @property
    def diurnal_swing_c(self) -> float | None:
        if self.temp_max_c is None or self.temp_min_c is None:
            return None
        return round(max(0.0, self.temp_max_c - self.temp_min_c), 2)

    @property
    def effective_temp_mean_c(self) -> float | None:
        if self.temp_mean_c is not None:
            return self.temp_mean_c
        if self.temp_min_c is not None and self.temp_max_c is not None:
            return round((self.temp_min_c + self.temp_max_c) / 2.0, 2)
        return None

    @property
    def has_aerosol_data(self) -> bool:
        return any(
            v is not None
            for v in (self.pm10_mean_ugm3, self.pm25_mean_ugm3, self.dust_mean_ugm3, self.co_mean_ugm3)
        )

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> DailyObservation:
        return cls(
            date=str(data["date"]),
            kind=str(data.get("kind", "observed")),
            rh_min_pct=data.get("rh_min_pct"),
            rh_mean_pct=data.get("rh_mean_pct"),
            temp_min_c=data.get("temp_min_c"),
            temp_max_c=data.get("temp_max_c"),
            temp_mean_c=data.get("temp_mean_c"),
            wet_bulb_max_c=data.get("wet_bulb_max_c"),
            wet_bulb_mean_c=data.get("wet_bulb_mean_c"),
            precip_sum_mm=data.get("precip_sum_mm"),
            wind_speed_mean_kmh=data.get("wind_speed_mean_kmh"),
            wind_dir_dominant_deg=data.get("wind_dir_dominant_deg"),
            harmattan_wind_hours=data.get("harmattan_wind_hours"),
            pm10_mean_ugm3=data.get("pm10_mean_ugm3"),
            pm10_max_ugm3=data.get("pm10_max_ugm3"),
            pm25_mean_ugm3=data.get("pm25_mean_ugm3"),
            dust_mean_ugm3=data.get("dust_mean_ugm3"),
            dust_max_ugm3=data.get("dust_max_ugm3"),
            co_mean_ugm3=data.get("co_mean_ugm3"),
            uv_index_max=data.get("uv_index_max"),
        )


def validate_payload(payload: dict[str, Any], schema_path: Path) -> None:
    """Validate a generated JSON payload against a Draft 2020-12 JSON Schema."""
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    validator = Draft202012Validator(schema, format_checker=FormatChecker())
    errors = sorted(validator.iter_errors(payload), key=lambda err: list(err.path))
    if errors:
        formatted = "; ".join(
            f"{'.'.join(str(p) for p in e.path) or '<root>'}: {e.message}"
            for e in errors[:5]
        )
        raise ValueError(f"Schema validation failed for {schema_path.name}: {formatted}")
