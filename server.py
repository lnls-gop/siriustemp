"""SiriusTemp web server.

Backend responsibilities are deliberately narrow:
- own PyEpics Channel Access objects and current values;
- serve the embedded PV hierarchy and persistent alarm/font settings;
- stream batched PV changes through a native WebSocket.

All navigation, chart lifecycle, zoom/pan and view state live in the browser.
"""

import atexit
import json
import logging
import os
import queue
import time
from datetime import datetime

from flask import Flask, Response, jsonify, render_template, request, send_from_directory
from werkzeug.utils import secure_filename
from simple_websocket import ConnectionClosed, Server

from temperature_dashboard.epics_monitor import PVMonitor, simulation_from_env
from temperature_dashboard.event_log import EventLogger
from temperature_dashboard.archiver_status import (
    ArchiverStatusError,
    get_temperature_snapshot,
)
from temperature_dashboard.problem_report import (
    PROBLEM_HEADER,
    ProblemReportError,
    build_problem_rows,
    iter_export as iter_diagnostic_export,
)
from temperature_dashboard.pv_config import (
    MAIN_BLOCKS,
    PV_COUNT,
    UNIQUE_PV_COUNT,
    all_pvs,
    unique_pvs,
    has_secondary,
    monitorable_keys,
    pvs_for_main,
    pvs_for_selection,
    secondary_blocks,
    selection_key,
)
from temperature_dashboard.realtime import ClientHub, UpdateBroker
from temperature_dashboard.settings_store import SettingsStore

logging.basicConfig(
    level=os.getenv("TEMP_DASH_LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
LOG = logging.getLogger("temperature_dashboard.server")

APP_TITLE = "SiriusTemp"
APP_VERSION = "1.0"
PROJECT_YEAR = datetime.now().year
BASE_DIR = os.path.abspath(os.path.dirname(__file__))
SETTINGS_FILE = os.getenv(
    "TEMP_DASH_SETTINGS_FILE", os.path.join(BASE_DIR, "runtime", "settings.json")
)
EVENT_LOG_FILE = os.getenv(
    "TEMP_DASH_EVENT_LOG_FILE", os.path.join(BASE_DIR, "runtime", "temperature_events.csv")
)
EVENT_LOG_MAX_BYTES = int(os.getenv("TEMP_DASH_EVENT_LOG_MAX_BYTES", str(10 * 1024 * 1024)))
EVENT_LOG_RETENTION_DAYS = int(os.getenv("TEMP_DASH_EVENT_LOG_RETENTION_DAYS", "90"))
EVENT_LOG_MAX_TOTAL_BYTES = int(os.getenv("TEMP_DASH_EVENT_LOG_MAX_TOTAL_BYTES", str(250 * 1024 * 1024)))
AUDIO_DIR = os.path.abspath(os.getenv("TEMP_DASH_AUDIO_DIR", os.path.join(BASE_DIR, "runtime", "alarm_audio")))
AUDIO_MAX_BYTES = int(os.getenv("TEMP_DASH_AUDIO_MAX_BYTES", str(12 * 1024 * 1024)))
ALLOWED_AUDIO_EXTENSIONS = frozenset(("wav", "mp3", "ogg", "m4a", "aac"))

app = Flask(__name__, static_folder="static", template_folder="templates")
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0

monitor = PVMonitor(unique_pvs(), simulation=simulation_from_env())
monitor.start()
settings = SettingsStore(SETTINGS_FILE)
hub = ClientHub()

PV_TO_SELECTIONS = {}
SELECTION_TO_PVS = {}
for main in MAIN_BLOCKS:
    if has_secondary(main):
        for secondary in secondary_blocks(main):
            key = selection_key(main, secondary)
            names = pvs_for_selection(main, secondary)
            SELECTION_TO_PVS[key] = names
            for name in names:
                PV_TO_SELECTIONS.setdefault(name, []).append(key)
    else:
        key = selection_key(main)
        names = pvs_for_selection(main)
        SELECTION_TO_PVS[key] = names
        for name in names:
            PV_TO_SELECTIONS.setdefault(name, []).append(key)

broker = UpdateBroker(
    monitor,
    hub,
    PV_TO_SELECTIONS,
    batch_period=float(os.getenv("TEMP_DASH_BATCH_SECONDS", "0.12")),
)
broker.start()

event_logger = EventLogger(
    monitor,
    settings,
    PV_TO_SELECTIONS,
    EVENT_LOG_FILE,
    startup_grace=float(os.getenv("TEMP_DASH_EVENT_LOG_GRACE_SECONDS", "8")),
    max_bytes=EVENT_LOG_MAX_BYTES,
    retention_days=EVENT_LOG_RETENTION_DAYS,
    max_total_bytes=EVENT_LOG_MAX_TOTAL_BYTES,
)
event_logger.start()


def _shutdown():
    try:
        event_logger.stop()
    finally:
        try:
            broker.stop()
        finally:
            monitor.stop()


atexit.register(_shutdown)


def _config_payload():
    systems = []
    for main in MAIN_BLOCKS:
        secondaries = []
        for secondary in secondary_blocks(main):
            key = selection_key(main, secondary)
            secondaries.append(
                {
                    "name": secondary,
                    "key": key,
                    "pv_count": len(SELECTION_TO_PVS[key]),
                    "pvnames": list(SELECTION_TO_PVS[key]),
                }
            )
        direct_key = None if secondaries else selection_key(main)
        systems.append(
            {
                "name": main,
                "pv_count": len(pvs_for_main(main)),
                "secondary_count": len(secondaries),
                "secondaries": secondaries,
                "direct_key": direct_key,
                "direct_pvnames": list(SELECTION_TO_PVS[direct_key]) if direct_key else [],
            }
        )
    return {
        "title": APP_TITLE,
        "pv_count": PV_COUNT,
        "unique_pv_count": UNIQUE_PV_COUNT,
        "backend": monitor.backend_label,
        "simulation": monitor.simulation,
        "systems": systems,
        "monitorable_keys": list(monitorable_keys()),
        "version": APP_VERSION,
        "project_year": PROJECT_YEAR,
    }


@app.route("/")
def index():
    return render_template("index.html", title=APP_TITLE, version=APP_VERSION)


@app.route("/api/config")
def api_config():
    return jsonify(_config_payload())


@app.route("/api/settings", methods=["GET", "POST"])
def api_settings():
    if request.method == "GET":
        return jsonify(settings.get())
    payload = request.get_json(silent=True) or {}
    try:
        data = settings.update(
            selection=payload.get("selection"),
            limits=payload.get("limits"),
            appearance=payload.get("appearance"),
            display=payload.get("display"),
            multiview_display=payload.get("multiview_display"),
            layout=payload.get("layout"),
            operation_mode=payload.get("operation_mode"),
            audio=payload.get("audio"),
            pvname=payload.get("pvname"),
            pv_thermal=payload.get("pv_thermal"),
            clear_pv_thermal=bool(payload.get("clear_pv_thermal")),
            pv_alarms=payload.get("pv_alarms"),
            clear_pv_alarms=bool(payload.get("clear_pv_alarms")),
        )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    event_logger.refresh_all()
    return jsonify(data)


def _audio_files():
    os.makedirs(AUDIO_DIR, exist_ok=True)
    items = []
    for name in sorted(os.listdir(AUDIO_DIR), key=str.lower):
        path = os.path.join(AUDIO_DIR, name)
        if not os.path.isfile(path):
            continue
        ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
        if ext not in ALLOWED_AUDIO_EXTENSIONS:
            continue
        items.append({"name": name, "size": os.path.getsize(path), "source": "file:" + name})
    return items


@app.route("/api/alarm-audio", methods=["GET", "POST"])
def api_alarm_audio():
    if request.method == "GET":
        return jsonify({"files": _audio_files(), "max_bytes": AUDIO_MAX_BYTES})
    if request.content_length and request.content_length > AUDIO_MAX_BYTES + 1024 * 64:
        return jsonify({"error": "Audio file is larger than the configured upload limit."}), 413
    uploaded = request.files.get("file")
    if uploaded is None or not uploaded.filename:
        return jsonify({"error": "Select a WAV, MP3, OGG, M4A or AAC audio file."}), 400
    filename = secure_filename(uploaded.filename)
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if not filename or ext not in ALLOWED_AUDIO_EXTENSIONS:
        return jsonify({"error": "Unsupported audio format. Use WAV, MP3, OGG, M4A or AAC."}), 400
    os.makedirs(AUDIO_DIR, exist_ok=True)
    path = os.path.join(AUDIO_DIR, filename)
    uploaded.save(path)
    if os.path.getsize(path) > AUDIO_MAX_BYTES:
        try:
            os.remove(path)
        except OSError:
            pass
        return jsonify({"error": "Audio file is larger than the configured upload limit."}), 413
    return jsonify({"ok": True, "files": _audio_files(), "selected": "file:" + filename})


@app.route("/api/alarm-audio/file/<path:filename>")
def alarm_audio_file(filename):
    safe = secure_filename(filename)
    if safe != filename:
        return jsonify({"error": "Invalid audio filename."}), 400
    return send_from_directory(AUDIO_DIR, safe, conditional=True, max_age=0)


@app.route("/api/events/download")
def api_events_download():
    format_name = str(request.args.get("format", "csv")).lower()
    if format_name not in ("csv", "txt"):
        return jsonify({"error": "format must be csv or txt"}), 400
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    filename = "sirius_temperature_events_{}.{}".format(stamp, format_name)
    mimetype = "text/csv" if format_name == "csv" else "text/plain"
    response = Response(event_logger.iter_export(format_name), content_type=mimetype + "; charset=utf-8")
    response.headers["Content-Disposition"] = 'attachment; filename="{}"'.format(filename)
    response.headers["Cache-Control"] = "no-store"
    return response




@app.route("/api/problems/download")
def api_problems_download():
    format_name = str(request.args.get("format", "csv")).lower()
    if format_name not in ("csv", "txt"):
        return jsonify({"error": "format must be csv or txt"}), 400

    started = time.monotonic()
    try:
        snapshot = get_temperature_snapshot()
        rows = build_problem_rows(
            snapshot.get("active_pvs") or (),
            snapshot.get("statuses") or {},
        )
    except (ArchiverStatusError, ProblemReportError) as exc:
        LOG.error("Sensor Faults generation failed: %s", exc)
        return jsonify({"error": str(exc)}), 503
    except Exception as exc:
        LOG.exception("Unexpected Sensor Faults generation failure")
        return jsonify({"error": "Unexpected diagnostic error: {}".format(exc)}), 500

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    filename = "sirius_temperature_sensor_faults_{}.{}".format(stamp, format_name)
    mimetype = "text/csv" if format_name == "csv" else "text/plain"
    response = Response(
        iter_diagnostic_export(
            rows,
            PROBLEM_HEADER,
            format_name,
            "SiriusTemp - SENSOR FAULTS",
        ),
        content_type=mimetype + "; charset=utf-8",
    )
    response.headers["Content-Disposition"] = 'attachment; filename="{}"'.format(filename)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Problem-PV-Count"] = str(len(rows))
    response.headers["X-Temperature-PV-Count"] = str(len(snapshot.get("temperature_pvs") or ()))
    response.headers["X-Excluded-Archiver-Status-PV-Count"] = str(len(snapshot.get("excluded_pvs") or ()))
    response.headers["X-Unknown-Archiver-Status-PV-Count"] = str(len(snapshot.get("unknown_status_pvs") or ()))
    response.headers["X-Scanned-Temperature-PV-Count"] = str(len(snapshot.get("active_pvs") or ()))
    response.headers["X-Diagnostic-Elapsed-Seconds"] = "{:.3f}".format(time.monotonic() - started)
    if snapshot.get("errors"):
        response.headers["X-Archiver-Degraded-Sources"] = str(len(snapshot["errors"]))
    LOG.info(
        "Sensor Faults ready: temperature=%d excluded_status=%d unknown_status=%d scanned=%d problems=%d elapsed=%.3fs",
        len(snapshot.get("temperature_pvs") or ()),
        len(snapshot.get("excluded_pvs") or ()),
        len(snapshot.get("unknown_status_pvs") or ()),
        len(snapshot.get("active_pvs") or ()),
        len(rows),
        time.monotonic() - started,
    )
    return response



@app.route("/api/health")
def api_health():
    return jsonify(
        {
            "ok": True,
            "backend": monitor.backend_label,
            "pv_count": PV_COUNT,
            "unique_pv_count": UNIQUE_PV_COUNT,
            "simulation": monitor.simulation,
            "event_log": EVENT_LOG_FILE,
            "event_log_retention_days": EVENT_LOG_RETENTION_DAYS,
            "event_log_max_bytes": EVENT_LOG_MAX_BYTES,
            "event_log_max_total_bytes": EVENT_LOG_MAX_TOTAL_BYTES,
            "alarm_audio_dir": AUDIO_DIR,
        }
    )


@app.route("/ws", websocket=True)
def websocket_endpoint():
    ws = Server.accept(request.environ, ping_interval=25, max_message_size=65536)
    client = hub.register()
    client.push(json.dumps({"type": "hello", "client_id": client.client_id}))

    try:
        while True:
            # Drain queued backend updates first to minimize display latency.
            for _ in range(24):
                try:
                    outgoing = client.queue.get_nowait()
                except queue.Empty:
                    break
                ws.send(outgoing)
                client.queue.task_done()

            try:
                raw = ws.receive(timeout=0.08)
            except TimeoutError:
                continue
            if raw is None:
                continue
            if isinstance(raw, bytes):
                raw = raw.decode("utf-8", errors="replace")
            try:
                message = json.loads(raw)
            except (TypeError, ValueError):
                ws.send(json.dumps({"type": "error", "message": "invalid JSON"}))
                continue

            action = message.get("action")
            if action == "subscribe":
                requested = message.get("selections") or []
                requested = [key for key in requested if key in SELECTION_TO_PVS]
                # UI has a finite number of panels; cap malformed clients.
                requested = requested[:20]
                hub.set_subscriptions(client.client_id, requested)
                for key in requested:
                    pvnames = SELECTION_TO_PVS[key]
                    snap = monitor.snapshot(pvnames)
                    ws.send(
                        json.dumps(
                            {
                                "type": "snapshot",
                                "selection": key,
                                "pvnames": list(pvnames),
                                "samples": [snap[name] for name in pvnames],
                            },
                            separators=(",", ":"),
                        )
                    )
                ws.send(
                    json.dumps(
                        {"type": "subscribed", "selections": requested},
                        separators=(",", ":"),
                    )
                )
            elif action == "ping":
                ws.send(json.dumps({"type": "pong"}))
            elif action == "unsubscribe":
                hub.set_subscriptions(client.client_id, [])
            else:
                ws.send(json.dumps({"type": "error", "message": "unknown action"}))

    except ConnectionClosed:
        pass
    except Exception:
        LOG.exception("WebSocket client loop failed")
    finally:
        hub.unregister(client.client_id)
    return ""


if __name__ == "__main__":
    host = os.getenv("TEMP_DASH_HOST", "0.0.0.0")
    port = int(os.getenv("TEMP_DASH_PORT", "8050"))
    LOG.info("Starting %s on http://%s:%s", APP_TITLE, host, port)
    app.run(host=host, port=port, threaded=True, debug=False)
