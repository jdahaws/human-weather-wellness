"""Canonical data attribution metadata (CC BY 4.0 Open-Meteo + Copernicus + optional WeatherNext 2)."""

from __future__ import annotations

from typing import Any


def build_attribution(*, weathernext2_enabled: bool = False, era5_enabled: bool = False, year: int = 2026) -> dict[str, Any]:
    """Return structured attribution required across API responses, MCP outputs, and web UI."""
    sources = [
        {
            "name": "Open-Meteo",
            "license": "CC BY 4.0 (Non-Commercial Free Tier)",
            "notice": "Weather and air quality forecast data by Open-Meteo.com, licensed under CC BY 4.0.",
            "url": "https://open-meteo.com/en/terms",
        },
        {
            "name": "Copernicus Atmosphere Monitoring Service (CAMS)",
            "license": "Copernicus License",
            "notice": f"Contains modified Copernicus Atmosphere Monitoring Service information {year} (via Open-Meteo Air Quality API).",
            "url": "https://atmosphere.copernicus.eu/",
        },
    ]
    if era5_enabled:
        sources.append(
            {
                "name": "Copernicus Climate Change Service (C3S) / ECMWF ERA5-Land",
                "license": "Copernicus License",
                "notice": f"Contains modified Copernicus Climate Change Service information {year} (1991-2020 climatology baselines via Google Earth Engine).",
                "url": "https://cds.climate.copernicus.eu/",
            }
        )
    if weathernext2_enabled:
        sources.append(
            {
                "name": "Google DeepMind WeatherNext 2",
                "license": "WeatherNext Data Terms",
                "notice": "Probabilistic meteorological ensemble exceedance guidance incorporates WeatherNext 2 forecasts.",
                "url": "https://deepmind.google/science/weathernext/",
            }
        )

    return {
        "license": "CC BY 4.0",
        "non_commercial": True,
        "open_meteo": "Weather & air quality data by Open-Meteo.com (CC BY 4.0 — strictly non-commercial).",
        "sources": sources,
    }
