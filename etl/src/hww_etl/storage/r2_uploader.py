"""S3-compatible Cloudflare R2 uploader via boto3.

Uploads all series, archive CSVs, and regional summaries FIRST, then uploads
`v1/manifest.json` LAST so downstream readers never observe a manifest pointing
to missing or partially published objects.
"""

from __future__ import annotations

import json
from pathlib import Path

import boto3
from botocore.config import Config as BotoConfig

from hww_etl.config import RuntimeSettings


def _content_type_and_cache(key: str) -> tuple[str, str]:
    if key.endswith(".csv"):
        return "text/csv; charset=utf-8", "public, max-age=86400, immutable"
    if key.endswith("manifest.json"):
        return "application/json; charset=utf-8", "public, max-age=300"
    return "application/json; charset=utf-8", "public, max-age=3600"


def upload_directory_to_r2(output_dir: Path, settings: RuntimeSettings) -> list[str]:
    """Upload every file under `<output_dir>/v1/` to Cloudflare R2, manifest last."""
    manifest = json.loads((output_dir / "v1" / "manifest.json").read_text(encoding="utf-8"))
    if manifest.get("run_mode") != "live":
        raise RuntimeError(f"Refusing to upload {manifest.get('run_mode')!r} data from {output_dir} to R2.")

    missing = [
        name
        for name, val in [
            ("R2_ENDPOINT_URL", settings.r2_endpoint_url),
            ("R2_ACCESS_KEY_ID", settings.r2_access_key_id),
            ("R2_SECRET_ACCESS_KEY", settings.r2_secret_access_key),
            ("R2_BUCKET_NAME", settings.r2_bucket_name),
        ]
        if not val
    ]
    if missing:
        raise RuntimeError(
            f"Missing R2 configuration in .env: {', '.join(missing)}. "
            "Use --local-only during development."
        )

    client = boto3.client(
        "s3",
        endpoint_url=settings.r2_endpoint_url,
        aws_access_key_id=settings.r2_access_key_id,
        aws_secret_access_key=settings.r2_secret_access_key,
        region_name="auto",
        config=BotoConfig(signature_version="s3v4", retries={"max_attempts": 3}),
    )

    v1_root = output_dir / "v1"
    all_files = sorted(p for p in v1_root.rglob("*") if p.is_file())
    data_files = [p for p in all_files if p.name != "manifest.json"]
    manifest_files = [p for p in all_files if p.name == "manifest.json"]

    uploaded_keys: list[str] = []
    for path in [*data_files, *manifest_files]:
        key = path.relative_to(output_dir).as_posix()
        content_type, cache_control = _content_type_and_cache(key)
        client.put_object(
            Bucket=settings.r2_bucket_name,
            Key=key,
            Body=path.read_bytes(),
            ContentType=content_type,
            CacheControl=cache_control,
        )
        uploaded_keys.append(key)

    return uploaded_keys
