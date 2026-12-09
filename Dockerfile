FROM python:3.10-slim-bookworm

LABEL org.opencontainers.image.title="SiriusTemp" \
      org.opencontainers.image.version="1.0" \
      org.opencontainers.image.description="Real-time Temperature Monitoring"

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    TZ=America/Sao_Paulo

RUN apt-get update && \
    apt-get install -y --no-install-recommends tzdata && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt /app/requirements.txt

RUN python -m pip install --upgrade pip && \
    python -m pip install -r /app/requirements.txt

COPY . /app

RUN mkdir -p /app/runtime/alarm_audio

ENV TEMP_DASH_HOST=0.0.0.0 \
    TEMP_DASH_PORT=8050 \
    TEMP_DASH_THREADS=40

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8050/api/health', timeout=3)"

CMD ["sh", "-c", "exec gunicorn --workers 1 --worker-class gthread --threads ${TEMP_DASH_THREADS:-40} --keep-alive 0 --timeout 60 --graceful-timeout 30 --bind ${TEMP_DASH_HOST:-0.0.0.0}:${TEMP_DASH_PORT:-8050} server:app"]
