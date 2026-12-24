"""Optional dead-man's-switch healthcheck ping (e.g., free Healthchecks.io)."""

from __future__ import annotations

import logging

import httpx

logger = logging.getLogger(__name__)


def ping_healthcheck(url: str | None, *, state: str = "ok", message: str = "") -> None:
    """Best-effort ping; never fails the pipeline if monitoring endpoint is unreachable."""
    if not url:
        return
    base = url.rstrip("/")
    target = f"{base}/start" if state == "start" else f"{base}/fail" if state == "fail" else base
    try:
        httpx.post(target, content=message.encode("utf-8"), timeout=8.0)
    except Exception as exc:  # noqa: BLE001
        logger.debug("Healthcheck ping skipped: %s", exc)
