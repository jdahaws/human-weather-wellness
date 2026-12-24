"""Writes schema-validated JSON and archival CSV artifacts to the local staging directory."""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any

from hww_etl.models import validate_payload


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def list_existing_archives(output_dir: Path, region_id: str) -> list[str]:
    archive_dir = output_dir / "v1" / "regions" / region_id / "archive"
    if not archive_dir.exists():
        return []
    dates: list[str] = []
    for p in sorted(archive_dir.glob("*.csv")):
        dates.append(p.stem)
    return dates


def write_region_artifacts(
    output_dir: Path,
    schemas_dir: Path,
    region_id: str,
    reference_date_str: str,
    summary_payload: dict[str, Any],
    series_payloads: dict[str, dict[str, Any]],
    archive_rows: list[dict[str, Any]],
) -> list[Path]:
    """Validate and write summary.json, series/<city>_90d.json, and archive/<date>.csv."""
    written: list[Path] = []
    region_root = output_dir / "v1" / "regions" / region_id

    # 1. Validate and write each city time series
    series_schema = schemas_dir / "city_series.schema.json"
    for city_slug, payload in series_payloads.items():
        validate_payload(payload, series_schema)
        target = region_root / "series" / f"{city_slug}_90d.json"
        _write_json(target, payload)
        written.append(target)

    # 2. Write raw flat CSV archive snapshot (secondary format for raw download links)
    archive_path = region_root / "archive" / f"{reference_date_str}.csv"
    archive_path.parent.mkdir(parents=True, exist_ok=True)
    if archive_rows:
        fieldnames = list(archive_rows[0].keys())
        with archive_path.open("w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(archive_rows)
        written.append(archive_path)

    # 3. Validate and write regional summary JSON
    validate_payload(summary_payload, schemas_dir / "regional_summary.schema.json")
    summary_path = region_root / "summary.json"
    _write_json(summary_path, summary_payload)
    written.append(summary_path)

    return written


def write_manifest(
    output_dir: Path,
    schemas_dir: Path,
    manifest_payload: dict[str, Any],
) -> Path:
    """Validate and write v1/manifest.json (always written/uploaded last)."""
    validate_payload(manifest_payload, schemas_dir / "manifest.schema.json")
    manifest_path = output_dir / "v1" / "manifest.json"
    _write_json(manifest_path, manifest_payload)
    return manifest_path
