"""Local rolling state cache so 90-day city histories survive upstream API outages.

Stores observed daily records in `<state_dir>/<region_id>/<city_slug>.json`, merges newly
fetched observed days over older records (keeping any cached value the new fetch is missing), and prunes records older than `retain_days`.
"""

from __future__ import annotations

import json
from dataclasses import fields
from datetime import date, timedelta
from pathlib import Path

from hww_etl.models import DailyObservation


class RollingStateCache:
    def __init__(self, state_dir: Path, retain_days: int = 120) -> None:
        self.state_dir = state_dir
        self.retain_days = retain_days

    def _path(self, region_id: str, city_slug: str) -> Path:
        return self.state_dir / region_id / f"{city_slug}.json"

    def load_observed(self, region_id: str, city_slug: str) -> dict[str, DailyObservation]:
        path = self._path(region_id, city_slug)
        if not path.exists():
            return {}
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            return {
                item["date"]: DailyObservation.from_dict(item)
                for item in raw.get("observations", [])
                if "date" in item
            }
        except Exception:  # noqa: BLE001
            return {}

    def merge_and_save(
        self,
        region_id: str,
        city_slug: str,
        fresh_records: list[DailyObservation],
        reference_date: date,
        *,
        save: bool = True,
    ) -> list[DailyObservation]:
        """Merge cached observed history with freshly fetched observed + forecast records.

        Pass `save=False` for backfills: saving would drop cached days after `reference_date`.
        """
        cached = self.load_observed(region_id, city_slug)
        cutoff_str = (reference_date - timedelta(days=self.retain_days)).isoformat()
        ref_str = reference_date.isoformat()

        merged: dict[str, DailyObservation] = {
            d: rec for d, rec in cached.items() if cutoff_str <= d <= ref_str
        }

        forecasts: list[DailyObservation] = []
        for rec in fresh_records:
            if rec.date < cutoff_str:
                continue
            if rec.date <= ref_str:
                prev = merged.get(rec.date)
                # Keep cached values for anything today's fetch is missing (e.g. a failed AQ call)
                if prev is not None:
                    for f in fields(DailyObservation):
                        if getattr(rec, f.name) is None:
                            setattr(rec, f.name, getattr(prev, f.name))
                rec.kind = "observed"
                merged[rec.date] = rec
            else:
                rec.kind = "forecast"
                forecasts.append(rec)

        observed_sorted = [merged[k] for k in sorted(merged.keys())]
        forecasts_sorted = sorted(forecasts, key=lambda r: r.date)
        if not save:
            return observed_sorted + forecasts_sorted

        # Persist observed records only (forecasts are always ephemeral)
        path = self._path(region_id, city_slug)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(
            json.dumps(
                {
                    "region_id": region_id,
                    "city_slug": city_slug,
                    "updated_reference_date": ref_str,
                    "observations": [o.to_dict() for o in observed_sorted],
                },
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )

        return observed_sorted + forecasts_sorted
