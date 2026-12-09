#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
PYTHON_BIN="${PYTHON_BIN:-python3.8}"

if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
  echo "ERROR: $PYTHON_BIN was not found. Set PYTHON_BIN to a Python 3.8 executable." >&2
  exit 1
fi

if [ ! -d .venv ]; then
  "$PYTHON_BIN" -m venv .venv
fi

. .venv/bin/activate
python -m pip install --upgrade "pip<25" >/dev/null
python -m pip install -r requirements.txt
python scripts/fetch_vendor.py
mkdir -p runtime
python scripts/verify_install.py

echo
echo "Installation complete."
echo "Run simulation: TEMP_DASH_SIMULATION=1 ./run.sh"
echo "Run EPICS CA:   ./run.sh"
