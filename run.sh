#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  echo "Virtual environment not found. Run ./install.sh first." >&2
  exit 1
fi
if [ ! -s static/vendor/echarts.min.js ]; then
  echo "ECharts vendor asset is missing. Run: .venv/bin/python scripts/fetch_vendor.py" >&2
  exit 1
fi
exec .venv/bin/python server.py
