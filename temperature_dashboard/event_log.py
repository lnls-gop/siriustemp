"""Persistent temperature event logger with bounded disk retention.

Events are recorded in the backend even when no browser is open.  The active
CSV is rotated at the local day boundary or when it reaches ``max_bytes``.
Rotated files are gzip-compressed and cleaned according to retention-age and
aggregate-size limits.
"""

import csv
import gzip
import io
import logging
import math
import os
import threading
import time
from datetime import datetime, timedelta

LOG = logging.getLogger("temperature_dashboard.events")

EVENT_STATES = frozenset(("WARNING", "ALARM", "OFFLINE"))
CSV_HEADER = (
    "timestamp",
    "event",
    "selection",
    "pvname",
    "value",
    "mode",
    "details",
)


def _number(value):
    if value in (None, "") or isinstance(value, bool):
        return None
    try:
        value = float(value)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None



def _export_timestamp(value):
    """Normalize stored timestamps for operator CSV/TXT exports.

    Historical logs from earlier releases may contain ISO-8601 ``T`` and a
    timezone offset. Exports deliberately preserve the recorded wall-clock
    fields while removing timezone syntax, yielding YYYY-MM-DD HH:MM:SS.
    """
    text = str(value or "").strip()
    if not text:
        return ""
    match = __import__("re").match(r"^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})", text)
    if match:
        return "{} {}".format(match.group(1), match.group(2))
    try:
        probe = text[:-1] + "+00:00" if text.endswith("Z") else text
        return datetime.fromisoformat(probe).strftime("%Y-%m-%d %H:%M:%S")
    except (TypeError, ValueError, AttributeError):
        return text

def _effective_limits(settings, selection, pvname):
    settings = settings or {}
    mode = (settings.get("operation_modes") or {}).get(selection, "mode_1")
    if mode not in ("mode_1", "mode_2"):
        mode = "mode_1"
    base = dict((settings.get("limits") or {}).get(selection) or {})

    if mode == "mode_1":
        base["thermal_min"] = None
        base["thermal_max"] = None
        override = (settings.get("pv_alarms") or {}).get(pvname)
        if override:
            for key in ("setpoint", "major_low", "minor_low", "minor_high", "major_high"):
                base[key] = override.get(key)
        return mode, base

    base["major_low"] = None
    base["minor_low"] = None
    base["minor_high"] = None
    base["major_high"] = None
    override = (settings.get("pv_thermal") or {}).get(pvname)
    if override:
        for key in ("setpoint", "thermal_min", "thermal_max"):
            base[key] = override.get(key)
    return mode, base


def classify_event(sample, limits, mode):
    """Return ``(state, details)`` using the same rules as the browser chart."""
    sample = sample or {}
    if not sample.get("connected"):
        return "OFFLINE", "Channel Access disconnected"
    value = _number(sample.get("value"))
    if value is None:
        return "OFFLINE", "No finite temperature value"

    if mode == "mode_2":
        tr_min = _number((limits or {}).get("thermal_min"))
        tr_max = _number((limits or {}).get("thermal_max"))
        if tr_min is not None and tr_max is not None and tr_min < tr_max:
            if value < tr_min:
                return "ALARM", "PV < TR Min ({:.6g} ºC)".format(tr_min)
            if value > tr_max:
                return "ALARM", "PV > TR Max ({:.6g} ºC)".format(tr_max)
        return "ONLINE", ""

    hi_hi = _number((limits or {}).get("major_high"))
    high = _number((limits or {}).get("minor_high"))
    low = _number((limits or {}).get("minor_low"))
    lo_lo = _number((limits or {}).get("major_low"))
    if hi_hi is not None and value >= hi_hi:
        return "ALARM", "PV >= HIHI ({:.6g} ºC)".format(hi_hi)
    if lo_lo is not None and value <= lo_lo:
        return "ALARM", "PV <= LOLO ({:.6g} ºC)".format(lo_lo)
    if high is not None and value >= high:
        return "WARNING", "PV >= HI ({:.6g} ºC)".format(high)
    if low is not None and value <= low:
        return "WARNING", "PV <= LO ({:.6g} ºC)".format(low)
    return "ONLINE", ""


class EventLogger:
    """Monitor configured PVs and persist transition events with log rotation."""

    def __init__(
        self,
        monitor,
        settings_store,
        pv_to_selections,
        path,
        startup_grace=8.0,
        batch_period=0.20,
        max_bytes=10 * 1024 * 1024,
        retention_days=90,
        max_total_bytes=250 * 1024 * 1024,
    ):
        self.monitor = monitor
        self.settings_store = settings_store
        self.pv_to_selections = {
            pv: tuple(selections) if not isinstance(selections, str) else (selections,)
            for pv, selections in pv_to_selections.items()
        }
        self.path = os.path.abspath(path)
        self.startup_grace = max(0.0, float(startup_grace))
        self.batch_period = max(0.05, float(batch_period))
        self.max_bytes = max(1024, int(max_bytes))
        self.retention_days = max(1, int(retention_days))
        self.max_total_bytes = max(self.max_bytes, int(max_total_bytes))
        self._changed = set()
        self._previous = {}
        self._lock = threading.RLock()
        self._file_lock = threading.RLock()
        self._event = threading.Event()
        self._stop = threading.Event()
        self._full_refresh = True
        self._started_at = None
        self._active_day = self._existing_file_day()
        self._thread = threading.Thread(
            target=self._run, name="temperature-event-logger", daemon=True
        )

    def _existing_file_day(self):
        try:
            stamp = os.path.getmtime(self.path)
        except OSError:
            return datetime.now().astimezone().date()
        return datetime.fromtimestamp(stamp).astimezone().date()

    def start(self):
        self._started_at = time.monotonic()
        self.monitor.add_listener(self.mark_changed)
        self.monitor.ensure_pvs(tuple(self.pv_to_selections))
        self._rotate_legacy_active_file()
        self._cleanup_archives()
        self._thread.start()

    def stop(self):
        self.monitor.remove_listener(self.mark_changed)
        self._stop.set()
        self._event.set()
        if self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def mark_changed(self, pvname):
        with self._lock:
            self._changed.add(pvname)
        self._event.set()

    def refresh_all(self):
        with self._lock:
            self._full_refresh = True
        self._event.set()

    def _drain(self):
        with self._lock:
            full = self._full_refresh
            self._full_refresh = False
            if full:
                names = tuple(self.pv_to_selections)
                self._changed.clear()
            else:
                names = tuple(self._changed)
                self._changed.clear()
            self._event.clear()
        return names

    def _archive_prefix(self):
        root, _ext = os.path.splitext(self.path)
        return root + "."

    def _rotate_legacy_active_file(self):
        """Rotate an active CSV created with an older header schema.

        Runtime logs survive application upgrades. Appending seven new-schema
        columns below an old ``value_c`` header would corrupt the CSV, so keep
        the old file as a compressed archive and begin a clean active file.
        """
        if not os.path.exists(self.path) or os.path.getsize(self.path) == 0:
            return
        try:
            with open(self.path, "r", encoding="utf-8-sig", newline="") as stream:
                first = next(csv.reader(stream), [])
        except (OSError, csv.Error, StopIteration):
            return
        if tuple(first) == tuple(CSV_HEADER):
            return

        root, _ext = os.path.splitext(self.path)
        suffix = datetime.now().strftime("%Y-%m-%d_%H-%M-%S") + "_schema"
        archive_gz = "{}.{}.csv.gz".format(root, suffix)
        counter = 1
        while os.path.exists(archive_gz):
            archive_gz = "{}.{}_{:02d}.csv.gz".format(root, suffix, counter)
            counter += 1
        with open(self.path, "rb") as source, gzip.open(archive_gz, "wb", compresslevel=6) as target:
            while True:
                chunk = source.read(1024 * 1024)
                if not chunk:
                    break
                target.write(chunk)
        os.remove(self.path)
        self._active_day = datetime.now().astimezone().date()

    def _archive_paths(self):
        directory = os.path.dirname(self.path) or "."
        prefix = os.path.basename(self._archive_prefix())
        try:
            names = os.listdir(directory)
        except OSError:
            return []
        paths = [
            os.path.join(directory, name)
            for name in names
            if name.startswith(prefix) and name.endswith(".csv.gz")
        ]
        return sorted(paths)

    def _rotate_if_needed(self, incoming_bytes=0):
        now = datetime.now().astimezone()
        try:
            size = os.path.getsize(self.path)
        except OSError:
            size = 0
        if not size:
            self._active_day = now.date()
            return
        if now.date() == self._active_day and size + incoming_bytes <= self.max_bytes:
            return

        root, _ext = os.path.splitext(self.path)
        suffix = now.strftime("%Y-%m-%d_%H-%M-%S")
        archive_csv = "{}.{}.csv".format(root, suffix)
        archive_gz = archive_csv + ".gz"
        counter = 1
        while os.path.exists(archive_gz) or os.path.exists(archive_csv):
            archive_csv = "{}.{}_{:02d}.csv".format(root, suffix, counter)
            archive_gz = archive_csv + ".gz"
            counter += 1
        os.replace(self.path, archive_csv)
        with open(archive_csv, "rb") as source, gzip.open(archive_gz, "wb", compresslevel=6) as target:
            while True:
                chunk = source.read(1024 * 1024)
                if not chunk:
                    break
                target.write(chunk)
        os.remove(archive_csv)
        self._active_day = now.date()
        self._cleanup_archives()

    def _cleanup_archives(self):
        now = datetime.now().astimezone()
        cutoff = now - timedelta(days=self.retention_days)
        paths = self._archive_paths()
        for path in list(paths):
            try:
                modified = datetime.fromtimestamp(os.path.getmtime(path)).astimezone()
            except OSError:
                continue
            if modified < cutoff:
                try:
                    os.remove(path)
                except OSError:
                    pass
        paths = self._archive_paths()
        total = 0
        sized = []
        for path in paths:
            try:
                stat = os.stat(path)
            except OSError:
                continue
            total += stat.st_size
            sized.append((stat.st_mtime, stat.st_size, path))
        for _mtime, size, path in sorted(sized):
            if total <= self.max_total_bytes:
                break
            try:
                os.remove(path)
                total -= size
            except OSError:
                pass

    def _row_text(self, row):
        buffer = io.StringIO()
        csv.writer(buffer).writerow(row)
        return buffer.getvalue()

    def _append(self, event, selection, pvname, sample, mode, details):
        directory = os.path.dirname(self.path)
        if directory:
            os.makedirs(directory, exist_ok=True)
        value = _number((sample or {}).get("value"))
        value_text = "" if value is None else "{:.3f}".format(value)
        timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        mode_text = "" if details == "Channel Access disconnected" else ("ALARMS" if mode == "mode_1" else "THERMAL")
        row = (
            timestamp,
            event,
            selection,
            pvname,
            value_text,
            mode_text,
            details,
        )
        row_text = self._row_text(row)
        with self._file_lock:
            self._rotate_if_needed(len(row_text.encode("utf-8")) + 256)
            new_file = not os.path.exists(self.path) or os.path.getsize(self.path) == 0
            with open(self.path, "a", encoding="utf-8", newline="") as stream:
                writer = csv.writer(stream)
                if new_file:
                    writer.writerow(CSV_HEADER)
                writer.writerow(row)
        LOG.info("Temperature event %s %s %s value=%s", event, selection, pvname, value_text or "N/A")

    def _iter_log_files(self):
        return self._archive_paths() + ([self.path] if os.path.exists(self.path) else [])

    def iter_rows(self):
        """Yield all retained event rows from oldest archive through active CSV."""
        files = self._iter_log_files()
        for path in files:
            opener = gzip.open if path.endswith(".gz") else open
            kwargs = {"mode": "rt", "encoding": "utf-8", "newline": ""}
            try:
                with opener(path, **kwargs) as stream:
                    for row in csv.DictReader(stream):
                        normalized = {key: row.get(key, "") for key in CSV_HEADER}
                        if not normalized.get("value") and row.get("value_c") not in (None, ""):
                            try:
                                normalized["value"] = "{:.3f}".format(float(row.get("value_c")))
                            except (TypeError, ValueError):
                                normalized["value"] = row.get("value_c", "")
                        elif normalized.get("value") not in (None, ""):
                            try:
                                normalized["value"] = "{:.3f}".format(float(normalized["value"]))
                            except (TypeError, ValueError):
                                pass
                        if normalized.get("details") == "Channel Access disconnected":
                            normalized["mode"] = ""
                        normalized["timestamp"] = _export_timestamp(normalized.get("timestamp"))
                        yield normalized
            except (OSError, EOFError, csv.Error):
                LOG.warning("Unable to read event log archive %s", path, exc_info=True)

    def iter_export(self, format_name="csv"):
        """Yield UTF-8 text for a combined CSV or human-readable TXT export."""
        format_name = str(format_name or "csv").lower()
        if format_name == "txt":
            yield "SiriusTemp - EVENT LOG\n"
            yield "timestamp | event | selection | pvname | value | mode | details\n"
            for row in self.iter_rows():
                yield "{timestamp} | {event} | {selection} | {pvname} | {value} | {mode} | {details}\n".format(**row)
            return
        yield "\ufeff"
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        writer.writerow(CSV_HEADER)
        yield buffer.getvalue()
        for row in self.iter_rows():
            buffer = io.StringIO()
            csv.writer(buffer).writerow([row[key] for key in CSV_HEADER])
            yield buffer.getvalue()

    def _evaluate(self, names):
        if not names:
            return
        settings = self.settings_store.get()
        states = self.monitor.state_for(names)
        for pvname in names:
            sample = states.get(pvname) or {"pvname": pvname, "connected": False, "value": None}
            for selection in self.pv_to_selections.get(pvname, ()):
                mode, limits = _effective_limits(settings, selection, pvname)
                current, details = classify_event(sample, limits, mode)
                key = (selection, pvname)
                previous = self._previous.get(key)
                self._previous[key] = current
                if current in EVENT_STATES and current != previous:
                    self._append(current, selection, pvname, sample, mode, details)

    def _run(self):
        while not self._stop.is_set():
            elapsed = time.monotonic() - (self._started_at or time.monotonic())
            if elapsed < self.startup_grace:
                self._stop.wait(min(0.25, self.startup_grace - elapsed))
                continue
            break

        self._evaluate(tuple(self.pv_to_selections))
        with self._lock:
            self._full_refresh = False
            self._changed.clear()

        while not self._stop.is_set():
            self._event.wait(timeout=0.75)
            if self._stop.is_set():
                break
            time.sleep(self.batch_period)
            self._evaluate(self._drain())
