"""Configuration loader for config/regions.json and environment variables."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from dotenv import load_dotenv


def find_repo_root(start: Path | None = None) -> Path:
    """Walk upward from cwd or this file until config/regions.json is found."""
    candidates = [start or Path.cwd(), Path(__file__).resolve()]
    for base in candidates:
        for parent in [base, *base.parents]:
            if (parent / "config" / "regions.json").exists():
                return parent
    raise FileNotFoundError("Could not locate repo root containing config/regions.json")


@dataclass(frozen=True)
class CityConfig:
    slug: str
    name: str
    country: str
    country_code: str
    lat: float
    lon: float
    elevation_m: float
    buffer_km: float


@dataclass(frozen=True)
class RegionConfig:
    id: str
    name: str
    short_name: str
    subtitle: str
    status: str
    index_module: str
    index_name: str
    baseline_file: str | None
    disclaimer: str
    bbox: dict[str, float]
    polygon: list[list[float]]
    thresholds: dict[str, Any]
    cities: list[CityConfig]


@dataclass(frozen=True)
class RuntimeSettings:
    repo_root: Path
    config_path: Path
    schemas_dir: Path
    state_dir: Path
    r2_endpoint_url: str | None
    r2_access_key_id: str | None
    r2_secret_access_key: str | None
    r2_bucket_name: str | None
    gee_project_id: str | None
    gee_service_account_key_path: str | None
    weathernext2_enabled: bool
    weathernext2_source: str
    weathernext2_gee_collection: str
    healthcheck_ping_url: str | None


@dataclass(frozen=True)
class AppConfig:
    schema_version: str
    defaults: dict[str, Any]
    regions: list[RegionConfig]
    settings: RuntimeSettings

    def get_region(self, region_id: str) -> RegionConfig:
        for region in self.regions:
            if region.id == region_id:
                return region
        raise KeyError(f"Unknown region_id: {region_id!r}")

    def active_regions(self) -> list[RegionConfig]:
        return [r for r in self.regions if r.status == "active"]


def load_config(repo_root: Path | None = None) -> AppConfig:
    root = find_repo_root(repo_root)
    load_dotenv(root / ".env")

    config_path = root / "config" / "regions.json"
    raw = json.loads(config_path.read_text(encoding="utf-8"))

    regions: list[RegionConfig] = []
    for item in raw["regions"]:
        cities = [
            CityConfig(
                slug=c["slug"],
                name=c["name"],
                country=c["country"],
                country_code=c.get("country_code", ""),
                lat=float(c["lat"]),
                lon=float(c["lon"]),
                elevation_m=float(c.get("elevation_m", 0)),
                buffer_km=float(c.get("buffer_km", 25)),
            )
            for c in item.get("cities", [])
        ]
        regions.append(
            RegionConfig(
                id=item["id"],
                name=item["name"],
                short_name=item["short_name"],
                subtitle=item.get("subtitle", ""),
                status=item["status"],
                index_module=item["index_module"],
                index_name=item["index_name"],
                baseline_file=item.get("baseline_file"),
                disclaimer=item.get("disclaimer", ""),
                bbox=item.get("bbox", {}),
                polygon=item.get("polygon", []),
                thresholds=item.get("thresholds", {}),
                cities=cities,
            )
        )

    state_dir_env = os.getenv("HWW_STATE_DIR", ".hww-state")
    state_dir = Path(state_dir_env)
    if not state_dir.is_absolute():
        state_dir = root / state_dir

    settings = RuntimeSettings(
        repo_root=root,
        config_path=config_path,
        schemas_dir=root / "schemas",
        state_dir=state_dir,
        r2_endpoint_url=os.getenv("R2_ENDPOINT_URL") or None,
        r2_access_key_id=os.getenv("R2_ACCESS_KEY_ID") or None,
        r2_secret_access_key=os.getenv("R2_SECRET_ACCESS_KEY") or None,
        r2_bucket_name=os.getenv("R2_BUCKET_NAME") or None,
        gee_project_id=os.getenv("GEE_PROJECT_ID") or None,
        gee_service_account_key_path=os.getenv("GEE_SERVICE_ACCOUNT_KEY_PATH") or None,
        weathernext2_enabled=os.getenv("WEATHERNEXT2_ENABLED", "false").lower() in ("1", "true", "yes"),
        weathernext2_source=os.getenv("WEATHERNEXT2_SOURCE", "gee"),
        weathernext2_gee_collection=os.getenv(
            "WEATHERNEXT2_GEE_COLLECTION",
            "projects/gcp-public-data-weathernext/assets/weathernext_2_0_0",
        ),
        healthcheck_ping_url=os.getenv("HEALTHCHECK_PING_URL") or None,
    )

    return AppConfig(
        schema_version=raw["schema_version"],
        defaults=raw["defaults"],
        regions=regions,
        settings=settings,
    )
