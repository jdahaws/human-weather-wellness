"""Builds v1/pressure.json: one small, plain-language overview of every region.

The home page, link previews, `/api/v1/pressure`, and the MCP overview tool all read this file.
"""

from __future__ import annotations

import json
import logging
from datetime import date
from pathlib import Path
from typing import Any

from hww_etl.config import AppConfig
from hww_etl.models import validate_payload
from hww_etl.storage.writer import write_json

logger = logging.getLogger(__name__)

# Plain-language hazard and place for each region
PLAIN_NAMES = {
    "sahel": ("Dry, dusty air", "the West African Sahel"),
    "south-asia-heat": ("Humid heat", "South Asia"),
    "tropical-arbovirus": ("Mosquito-friendly weather", "the tropical Americas"),
    "urban-smoke-basins": ("Smoke and trapped air", "South and Southeast Asia"),
}

MOSQUITO_HAZARD = PLAIN_NAMES["tropical-arbovirus"][0]

# The top mosquito tier is common in the tropics, so "Extreme" would read as an emergency.
# Keep in step with schemas/tier-labels.ts. The `tier` values themselves don't change.
TIER_WORDS = {
    MOSQUITO_HAZARD: {
        "Low": "Unfavorable",
        "Moderate": "Less favorable",
        "High": "Favorable",
        "Extreme": "Very favorable",
    }
}


def _tier_word(hazard: str, tier: str) -> str:
    return TIER_WORDS.get(hazard, {}).get(tier, tier)


VS_NORMAL_KEYS = (
    "text",
    "baseline_period",
    "temp_normal_c",
    "temp_departure_c",
    "temp_comparison",
    "rh_normal_pct",
    "rh_departure_pts",
    "rh_comparison",
)

NOTE = (
    "Scores show weather and air exposure, not illness. Each region uses its own formula, "
    "so scores can't be compared between regions. A null score means missing data, never low risk."
)


def _day(iso: str) -> str:
    d = date.fromisoformat(iso)
    return f"{d:%b} {d.day}"


def _points(score: float) -> int:
    """Round halves up like the website does, so a sentence and its badge always agree."""
    return int(score + 0.5)


def _outlook_phrase(trend: dict[str, Any] | None) -> str:
    if not trend:
        return ""
    days = trend["days_compared"]
    if trend["direction"] == "rising":
        return f", rising to about {_points(trend['peak_score'])} around {_day(trend['peak_date'])}"
    if trend["direction"] == "falling":
        return f", easing over the next {days} days"
    return f", holding steady over the next {days} days"


def city_text(hazard: str, city: dict[str, Any]) -> str:
    """One sentence that stays true when shared later, so it names dates instead of 'today'."""
    now = city["current"]
    place = f"{city['name']}, {city['country']}"
    if now["risk_score"] is None:
        return f"{place}: no current data for {hazard.lower()}."
    return (
        f"{place}: {hazard.lower()} scored {_points(now['risk_score'])}/100 ({_tier_word(hazard, now['tier'])}) on {_day(now['date'])}"
        f"{_outlook_phrase(city['trend_10d'])}."
    )


def region_text(hazard: str, reference_date: str, cities: list[dict[str, Any]]) -> str:
    """Counts only cities with a score for the reference day; older cached scores are left out."""
    fresh = [c for c in cities if c["current"]["data_status"] == "ok"]
    if not fresh:
        return f"No current data for {_day(reference_date)}."
    high = sum(1 for c in fresh if c["current"]["tier"] in ("High", "Extreme"))
    top_tiers = f"{_tier_word(hazard, 'High')} or {_tier_word(hazard, 'Extreme')}"
    total = f"{len(fresh)} cities" + (" with data" if len(fresh) < len(cities) else "")
    if high == len(cities):
        count = f"All {total} scored {top_tiers}"
    else:
        count = f"{high or 'None'} of {total} scored {top_tiers}"
    top = max(fresh, key=lambda c: c["current"]["risk_score"])
    text = (
        f"{count} on {_day(reference_date)}. {top['name']} was highest at "
        f"{_points(top['current']['risk_score'])}/100{_outlook_phrase(top['trend_10d'])}."
    )
    rising = [c for c in fresh if c is not top and (c["trend_10d"] or {}).get("direction") == "rising"]
    if rising:
        c = max(rising, key=lambda c: c["trend_10d"]["peak_score"] - c["current"]["risk_score"])
        text += (
            f" {c['name']} is forecast to rise from {_points(c['current']['risk_score'])} to about "
            f"{_points(c['trend_10d']['peak_score'])} around {_day(c['trend_10d']['peak_date'])}."
        )
    return text


def _vs_normal(city: dict[str, Any]) -> dict[str, Any] | None:
    """How the city's day compares with its 1991-2020 normal, or None if that isn't known."""
    anomaly = city["climatology_anomaly"]
    if not anomaly.get("text"):
        return None
    return {k: anomaly[k] for k in VS_NORMAL_KEYS}


def _city_entry(hazard: str, city: dict[str, Any]) -> dict[str, Any]:
    now = city["current"]
    return {
        "slug": city["slug"],
        "name": city["name"],
        "country": city["country"],
        "date": now["date"],
        "data_status": now["data_status"],
        "risk_score": now["risk_score"],
        "tier": now["tier"],
        "primary_driver": now["primary_driver"],
        "text": city_text(hazard, city),
        "vs_normal": _vs_normal(city),
        "outlook": [{k: d[k] for k in ("date", "risk_score", "tier", "data_coverage")} for d in city["outlook_14d"]],
    }


def write_pressure(
    config: AppConfig, output_dir: Path, generated_at: str, reference_date: str, attribution: dict[str, Any]
) -> Path:
    """Combine every region summary on disk, including regions skipped by --region."""
    schemas = config.settings.schemas_dir
    regions: list[dict[str, Any]] = []
    for region in config.active_regions():
        path = output_dir / "v1" / "regions" / region.id / "summary.json"
        if not path.exists():
            continue
        summary = json.loads(path.read_text(encoding="utf-8"))
        try:
            validate_payload(summary, schemas / "regional_summary.schema.json")
        except Exception as exc:  # noqa: BLE001
            logger.warning("Leaving %s out of the overview: its summary is in an old format (%s)", region.id, exc)
            continue
        hazard, place = PLAIN_NAMES.get(region.id, (region.index_name, region.name))
        regions.append(
            {
                "region_id": region.id,
                "region_name": region.name,
                "short_name": region.short_name,
                "hazard": hazard,
                "place": place,
                "reference_date_utc": summary["reference_date_utc"],
                "text": region_text(hazard, summary["reference_date_utc"], summary["cities"]),
                "cities": [_city_entry(hazard, c) for c in summary["cities"]],
            }
        )
    payload = {
        "schema_version": config.schema_version,
        "generated_at_utc": generated_at,
        "reference_date_utc": reference_date,
        "note": NOTE,
        "attribution": attribution,
        "regions": regions,
    }
    validate_payload(payload, schemas / "pressure.schema.json")
    out = output_dir / "v1" / "pressure.json"
    write_json(out, payload)
    return out
