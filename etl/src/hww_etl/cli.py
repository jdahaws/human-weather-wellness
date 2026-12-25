"""CLI entrypoint for Human Weather Wellness Monitor ETL (`hww-etl`)."""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, date, datetime
from pathlib import Path

from hww_etl.config import load_config
from hww_etl.models import validate_payload
from hww_etl.ops.healthcheck import ping_healthcheck
from hww_etl.pipeline import run_pipeline
from hww_etl.sources.gee_era5 import compute_era5_land_baselines_gee


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="hww-etl",
        description="Human Weather Wellness Monitor — Daily Non-Commercial ETL Pipeline",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    run_cmd = sub.add_parser("run", help="Run the daily ETL pipeline")
    run_cmd.add_argument(
        "--mock",
        action="store_true",
        help="Generate synthetic data into dist-data/mock (no external API calls, never uploaded)",
    )
    run_cmd.add_argument(
        "--local-only",
        action="store_true",
        help="Write outputs to local directory only (skip Cloudflare R2 upload)",
    )
    run_cmd.add_argument(
        "--output-dir",
        type=Path,
        default=None,
        help="Local staging output directory (default: <repo>/dist-data, or a subfolder for mock/backfill runs)",
    )
    run_cmd.add_argument(
        "--region",
        type=str,
        default=None,
        help="Limit run to a single active region id (e.g., sahel)",
    )
    run_cmd.add_argument(
        "--date",
        type=str,
        default=None,
        help="Backfill a past UTC date (YYYY-MM-DD) into dist-data/backfill/<date>; never uploaded",
    )

    base_cmd = sub.add_parser(
        "compute-baselines",
        help="Precompute 1991-2020 ECMWF/ERA5_LAND/DAILY_AGGR baselines via Google Earth Engine",
    )
    base_cmd.add_argument("--region", type=str, default="sahel", help="Target region id")
    base_cmd.add_argument("--start-year", type=int, default=1991)
    base_cmd.add_argument("--end-year", type=int, default=2020)

    val_cmd = sub.add_parser("validate", help="Validate generated JSON files against schemas/")
    val_cmd.add_argument(
        "--data-dir",
        type=Path,
        default=None,
        help="Directory containing v1/ outputs (default: <repo>/dist-data)",
    )

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    config = load_config()

    if args.command == "run":
        ref_date = date.fromisoformat(args.date) if args.date else None
        dist_data = config.settings.repo_root / "dist-data"
        if args.output_dir:
            output_dir = args.output_dir
        elif args.mock:
            output_dir = dist_data / "mock"
        elif ref_date and ref_date < datetime.now(UTC).date():
            output_dir = dist_data / "backfill" / ref_date.isoformat()
        else:
            output_dir = dist_data
        ping_healthcheck(config.settings.healthcheck_ping_url, state="start")
        try:
            result = run_pipeline(
                config,
                output_dir=output_dir,
                mock=args.mock,
                local_only=args.local_only,
                region_filter=args.region,
                reference_date=ref_date,
            )
            ping_healthcheck(
                config.settings.healthcheck_ping_url,
                state="ok",
                message=json.dumps(result),
            )
            print(json.dumps(result, indent=2))
            return 0
        except Exception as exc:  # noqa: BLE001
            ping_healthcheck(
                config.settings.healthcheck_ping_url,
                state="fail",
                message=str(exc),
            )
            print(f"ERROR: {exc}", file=sys.stderr)
            return 1

    if args.command == "compute-baselines":
        region = config.get_region(args.region)
        target_rel = region.baseline_file or f"config/baselines/{region.id}_era5_1991_2020.json"
        out_path = config.settings.repo_root / target_rel
        compute_era5_land_baselines_gee(
            region,
            config.settings,
            out_path,
            start_year=args.start_year,
            end_year=args.end_year,
        )
        print(f"Computed 1991-2020 ERA5-Land baselines -> {out_path}")
        return 0

    if args.command == "validate":
        data_dir = args.data_dir or (config.settings.repo_root / "dist-data")
        schemas = config.settings.schemas_dir
        manifest_file = data_dir / "v1" / "manifest.json"
        validate_payload(json.loads(manifest_file.read_text(encoding="utf-8")), schemas / "manifest.schema.json")
        validate_payload(
            json.loads((data_dir / "v1" / "pressure.json").read_text(encoding="utf-8")), schemas / "pressure.schema.json"
        )
        checked = 2
        for summary_file in sorted((data_dir / "v1" / "regions").glob("*/summary.json")):
            validate_payload(
                json.loads(summary_file.read_text(encoding="utf-8")),
                schemas / "regional_summary.schema.json",
            )
            checked += 1
        for series_file in sorted((data_dir / "v1" / "regions").glob("*/series/*_90d.json")):
            validate_payload(
                json.loads(series_file.read_text(encoding="utf-8")),
                schemas / "city_series.schema.json",
            )
            checked += 1
        print(f"OK: validated {checked} JSON artifacts against {schemas}")
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
