#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -x .venv/bin/gunicorn ]; then
  echo "Virtual environment not found. Run ./install.sh first." >&2
  exit 1
fi
HOST="${TEMP_DASH_HOST:-0.0.0.0}"
PORT="${TEMP_DASH_PORT:-8050}"
# One worker is intentional: PyEpics state is process-local. Threads provide
# concurrent HTTP/WebSocket clients while sharing the same CA monitor/cache.
# Disable HTTP connection reuse and enable worker heartbeat supervision.
exec .venv/bin/gunicorn \
  --workers 1 \
  --worker-class gthread \
  --threads "${TEMP_DASH_THREADS:-40}" \
  --keep-alive 0 \
  --timeout 60 \
  --graceful-timeout 30 \
  --bind "${HOST}:${PORT}" \
  server:app
