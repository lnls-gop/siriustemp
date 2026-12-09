"""On-demand report for current temperature PV problems.

Candidate PVs must already have passed the Archiver getPVStatus gate.  The
three operator-defined Archiver states (Paused, Appliance assigned and Not
being archived) are therefore excluded before this module performs any
Channel Access read.
"""

import csv
import io
import math
import os
from datetime import datetime

try:
    import epics
except ModuleNotFoundError:  # unit tests / source inspection without PyEpics
    epics = None

PROBLEM_HEADER = ("timestamp", "pvname", "value", "problem")
CSV_BOM = "\ufeff"


class ProblemReportError(RuntimeError):
    """Raised when the live diagnostic scan cannot be completed safely."""


def _number(value):
    if value in (None, "") or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _format_value(value):
    number = _number(value)
    return "" if number is None else "{:.3f}".format(number)


def classify_value(value):
    number = _number(value)
    if number is None:
        return None
    if 0.0 <= number <= 1.0:
        return "SENSOR FAULT/ IOC DISCONNECTED"
    if 200.0 <= number <= 410.0:
        return "Possible configuration error/calibration coefficients"
    if number > 410.0:
        return "SENSOR / HARDWARE FAULT"
    return None


def _float_env(name, default, minimum=0.1):
    try:
        return max(minimum, float(os.getenv(name, str(default))))
    except (TypeError, ValueError):
        return float(default)


def _batch_read(names, timeout, connection_timeout):
    if epics is None:
        raise ProblemReportError("PyEpics is not installed")
    try:
        epics.ca.initialize_libca()
        epics.ca.use_initial_context()
        values = epics.caget_many(
            list(names),
            timeout=timeout,
            connection_timeout=connection_timeout,
        )
    except Exception as exc:
        raise ProblemReportError(
            "Channel Access batch read failed: {}: {}".format(type(exc).__name__, exc)
        ) from exc
    if values is None or len(values) != len(names):
        raise ProblemReportError("Channel Access batch read returned an incomplete value list")
    return list(values)


def read_values_bounded(pvnames):
    """Read active temperature PVs with bounded PyEpics ``caget_many`` calls.

    ``caget_many`` is intended for large PV lists and has explicit connection
    and get timeouts.  A second, slightly longer pass is made only for entries
    that returned ``None``.  No multiprocessing child is used: this avoids
    process-spawn/IPC interactions inside Gunicorn gthread workers that could
    leave the HTTP download request indefinitely in GENERATING....
    """
    names = tuple(sorted({str(name).strip() for name in (pvnames or ()) if str(name).strip()}))
    if not names:
        return {}

    connection_timeout = _float_env("TEMP_DASH_PROBLEM_CA_CONNECTION_TIMEOUT", 3.0)
    get_timeout = _float_env("TEMP_DASH_PROBLEM_CA_GET_TIMEOUT", 1.0)
    retry_connection_timeout = _float_env("TEMP_DASH_PROBLEM_CA_RETRY_CONNECTION_TIMEOUT", 1.5)
    retry_get_timeout = _float_env("TEMP_DASH_PROBLEM_CA_RETRY_GET_TIMEOUT", 2.0)

    first_values = _batch_read(names, get_timeout, connection_timeout)
    result = dict(zip(names, first_values))

    missing = tuple(name for name, value in result.items() if value is None)
    if missing:
        retry_values = _batch_read(missing, retry_get_timeout, retry_connection_timeout)
        for name, value in zip(missing, retry_values):
            if value is not None:
                result[name] = value
    return result


def build_problem_rows(pvnames, status_info, value_reader=None, now=None):
    """Build rows for getPVStatus-approved temperature PVs only.

    ``pvnames`` is expected to be the active set produced after excluding
    Paused / Appliance assigned / Not being archived PVs.  PVs whose Archiver
    connectionState is explicitly false do not need a CA get: they are emitted
    directly as communication failures.  A ``None`` returned by caget_many is
    never sufficient on its own to label a PV disconnected because PyEpics
    documents that it can also mean a get timeout.
    """
    names = tuple(sorted({str(name).strip() for name in (pvnames or ()) if str(name).strip()}))
    status_info = status_info or {}
    timestamp = (now or datetime.now()).strftime("%Y-%m-%d %H:%M:%S")
    rows = []

    confirmed_disconnected = tuple(
        name
        for name in names
        if (status_info.get(name) or {}).get("connection_state") is False
    )
    ca_names = tuple(name for name in names if name not in set(confirmed_disconnected))
    values = (value_reader or read_values_bounded)(ca_names)

    for pvname in confirmed_disconnected:
        rows.append({
            "timestamp": timestamp,
            "pvname": pvname,
            "value": "",
            "problem": "Channel Access disconnected",
        })

    for pvname in ca_names:
        value = values.get(pvname)
        problem = classify_value(value)
        if problem:
            rows.append({
                "timestamp": timestamp,
                "pvname": pvname,
                "value": _format_value(value),
                "problem": problem,
            })
        # If value is None but getPVStatus did not explicitly report a false
        # connectionState, omit it rather than creating a false disconnect.

    rows.sort(key=lambda item: item["pvname"])
    return rows


def iter_export(rows, header, format_name="csv", title="SiriusTemp"):
    rows = list(rows or ())
    header = tuple(header)
    format_name = str(format_name or "csv").lower()
    if format_name == "txt":
        yield title + "\n"
        yield " | ".join(header) + "\n"
        for row in rows:
            yield " | ".join(str(row.get(key, "")) for key in header) + "\n"
        return

    yield CSV_BOM
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(header)
    yield buffer.getvalue()
    for row in rows:
        buffer = io.StringIO()
        csv.writer(buffer).writerow([row.get(key, "") for key in header])
        yield buffer.getvalue()
