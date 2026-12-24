#!/usr/bin/env bash
# Daily flock-guarded ETL runner for Ubuntu systemd user timer or crontab.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
LOCK_FILE="${REPO_ROOT}/.hww-etl.lock"

exec 9>"${LOCK_FILE}"
if ! flock -n 9; then
  echo "[hww-etl] Another ETL instance is already running; skipping." >&2
  exit 0
fi

cd "${REPO_ROOT}/etl"
exec uv run hww-etl run "$@"
