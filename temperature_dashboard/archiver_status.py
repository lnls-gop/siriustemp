"""Archiver Appliance discovery/status support for temperature diagnostics.

The diagnostic workflow deliberately separates three concepts:

* ``getAllPVs?limit=-1`` defines the Archiver PV universe;
* the operator-provided case-sensitive regular expressions identify temperature PVs;
* ``getPVStatus`` identifies PVs that must not be treated as temperature faults
  (Paused, Appliance assigned, Not being archived) and supplies connectionState
  metadata used to avoid false Channel Access disconnect reports.

The Dashboard ``pv_config.py`` hierarchy is not used as a diagnostic source.
"""

import concurrent.futures
import json
import logging
import os
import re
import ssl
import threading
import time
import urllib.parse
import urllib.request

LOG = logging.getLogger("temperature_dashboard.archiver_status")

DEFAULT_ALL_PV_URLS = ()

DEFAULT_STATUS_URLS = ()

EXCLUDED_STATUSES = frozenset((
    "Paused",
    "Appliance assigned",
    "Not being archived",
))

STATUS_PRIORITY = (
    "Paused",
    "Appliance assigned",
    "Not being archived",
)

TEMPERATURE_PV_PATTERNS = (
    r"^.+:.:EPS[^:]*:.*TT([A-Z][0-9]*|[0-9]+)$",
    r"^(?!.*(?:LinearCoef|AngularCoef|IGBT|HVT|Switches|TempState|Concrete|SysErr|ModErr|SysWarn|ModWarn))(?!RA-.*(?:ToSIA03|ToSIA04))(?!.*:[^:]*Temp[^:]*(?:State|Alarm|Check|PIDOut|PIDRef|Ref|Rate))(?!.*TempSwitch)(?:.*:[^:]*Temp(?!o)[^:]*-Mon|.*:(?:T|T[0-9]+(?:Up|Down)?|T(?:amb|in|out|inUp|inDown|Up|Down|ms|Drift|Env)|dT|OutT|PCBT|RectifierT|CoupW?T|Cylin[0-9]+(?:W|Wd)?T|Disc[0-9]+Wd?T|Pl[0-9]+WT|GlassWinT|WInT)-Mon|.*:[^:]*Temp(?:[0-9]+|Encoder|Motor|Redutor)|.*:(?:Temperature|ExtTemp|IntTemp)|.*:(?:[A-Z0-9_]+_)?TEMP(?:_[A-Z0-9]+)?|.*:temp[0-9]*|SI-SRCK[^:]*:TempAmbMedia)$",
)
_COMPILED_TEMPERATURE_PATTERNS = tuple(re.compile(pattern) for pattern in TEMPERATURE_PV_PATTERNS)


class ArchiverStatusError(RuntimeError):
    """Raised when no usable Archiver source can answer a required query."""


def _split_urls(env_name, defaults):
    raw = os.getenv(env_name, "").strip()
    if not raw:
        return tuple(defaults)
    return tuple(item.strip() for item in raw.split(";") if item.strip())


def _ssl_context():
    verify = os.getenv("TEMP_DASH_ARCHIVER_VERIFY_SSL", "0").strip().lower() in {
        "1", "true", "yes", "on"
    }
    return ssl.create_default_context() if verify else ssl._create_unverified_context()


def _http_timeout():
    try:
        return max(1.0, float(os.getenv("TEMP_DASH_ARCHIVER_TIMEOUT", "8")))
    except (TypeError, ValueError):
        return 8.0


def _status_batch_size():
    try:
        return max(10, min(500, int(os.getenv("TEMP_DASH_ARCHIVER_STATUS_BATCH", "300"))))
    except (TypeError, ValueError):
        return 300


def _request_json(url, data=None, timeout=None):
    headers = {
        "Accept": "application/json",
        "User-Agent": "sirius-temperature-readings/1.0",
    }
    if data is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded; charset=utf-8"
    request = urllib.request.Request(url, data=data, headers=headers)
    with urllib.request.urlopen(
        request,
        timeout=timeout or _http_timeout(),
        context=_ssl_context(),
    ) as response:
        status = getattr(response, "status", 200)
        if status != 200:
            raise RuntimeError("HTTP {}".format(status))
        return json.loads(response.read().decode("utf-8"))


def _extract_pv_name(item):
    if isinstance(item, str):
        return item.strip()
    if isinstance(item, dict):
        value = item.get("pvName") or item.get("pv") or item.get("pvname") or item.get("name")
        return str(value).strip() if value else ""
    return ""


def is_temperature_pv_name(pvname):
    """Case-sensitive temperature regex match."""
    text = str(pvname or "").strip()
    return bool(text) and any(pattern.match(text) for pattern in _COMPILED_TEMPERATURE_PATTERNS)


def temperature_pvs(pvnames):
    return {
        str(name).strip()
        for name in (pvnames or ())
        if str(name).strip() and is_temperature_pv_name(name)
    }


def _fetch_all_one(url):
    payload = _request_json(url)
    if not isinstance(payload, list):
        raise ValueError("getAllPVs did not return a JSON list")
    return {name for name in (_extract_pv_name(item) for item in payload) if name}


def fetch_all_pvs(urls=None):
    """Return the union from all reachable getAllPVs sources.

    We intentionally degrade gracefully if one Archiver endpoint is temporarily
    unavailable; the report fails only when *all* configured sources fail.
    """
    urls = tuple(urls or _split_urls("TEMP_DASH_ALL_PV_URLS", DEFAULT_ALL_PV_URLS))
    if not urls:
        raise ArchiverStatusError("No getAllPVs endpoint is configured")
    union = set()
    errors = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(4, len(urls))) as executor:
        futures = {executor.submit(_fetch_all_one, url): url for url in urls}
        for future, url in list(futures.items()):
            try:
                names = future.result()
                union.update(names)
                LOG.info("getAllPVs %s returned %d PVs", url, len(names))
            except Exception as exc:
                errors.append("{}: {}: {}".format(url, type(exc).__name__, exc))
                LOG.warning("getAllPVs failed for %s: %s", url, exc)
    if not union:
        raise ArchiverStatusError("Unable to query getAllPVs: {}".format("; ".join(errors)))
    return union, tuple(errors)


def _normalize_status(value):
    text = str(value or "").strip().rstrip(".").strip()
    folded = text.casefold()
    aliases = {
        "paused": "Paused",
        "appliance assigned": "Appliance assigned",
        "not being archived": "Not being archived",
        "being archived": "Being archived",
        "initial sampling": "Initial sampling",
    }
    return aliases.get(folded, text)


def _normalize_connection_state(value):
    if isinstance(value, bool):
        return value
    if value is None:
        return None
    text = str(value).strip().lower()
    if text in ("true", "yes", "1", "connected"):
        return True
    if text in ("false", "no", "0", "disconnected"):
        return False
    return None


def _iter_status_items(payload):
    if isinstance(payload, list):
        for item in payload:
            if isinstance(item, dict):
                yield item
    elif isinstance(payload, dict):
        # Normal getPVStatus responses are dictionaries for a single PV or a
        # list for multiple PVs. Be tolerant of wrappers used by site versions.
        wrapped = payload.get("pvs") or payload.get("results") or payload.get("items")
        if isinstance(wrapped, list):
            for item in wrapped:
                if isinstance(item, dict):
                    yield item
        else:
            yield payload


def _parse_status_payload(payload):
    result = {}
    for item in _iter_status_items(payload):
        pvname = _extract_pv_name(item)
        if not pvname:
            continue
        status = _normalize_status(item.get("status"))
        connection_state = _normalize_connection_state(
            item.get("connectionState", item.get("connected"))
        )
        result[pvname] = {
            "status": status,
            "connection_state": connection_state,
            "appliance": str(item.get("appliance") or "").strip(),
        }
    return result


def _chunks(items, size):
    items = tuple(items)
    for start in range(0, len(items), size):
        yield items[start:start + size]


def _fetch_status_batch(url, names):
    # The Archiver documentation explicitly supports CSV pv=... in a POST body
    # when the list is too large for a GET URL.
    body = urllib.parse.urlencode({"pv": ",".join(names)}).encode("utf-8")
    payload = _request_json(url, data=body)
    return _parse_status_payload(payload)


def fetch_pv_statuses(pvnames, urls=None):
    """Query getPVStatus in bounded parallel batches across reachable sources.

    A PV is considered status-known when at least one source returns a status or
    connectionState for it. Unknown-status PVs are deliberately *not* passed to
    the problem scan: without getPVStatus confirmation we cannot safely know
    whether they are Paused/Appliance assigned/Not being archived.
    """
    names = tuple(sorted({str(name).strip() for name in (pvnames or ()) if str(name).strip()}))
    if not names:
        return {}, tuple()
    urls = tuple(urls or _split_urls("TEMP_DASH_PV_STATUS_URLS", DEFAULT_STATUS_URLS))
    if not urls:
        raise ArchiverStatusError("No getPVStatus endpoint is configured")

    batches = tuple(_chunks(names, _status_batch_size()))
    per_source = {url: {} for url in urls}
    source_successes = {url: 0 for url in urls}
    errors = []
    max_workers = min(8, max(1, len(urls) * min(4, len(batches))))
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as executor:
        futures = {}
        for url in urls:
            for batch in batches:
                futures[executor.submit(_fetch_status_batch, url, batch)] = (url, batch)
        for future, (url, batch) in list(futures.items()):
            try:
                result = future.result()
                per_source[url].update(result)
                source_successes[url] += 1
            except Exception as exc:
                errors.append("{} batch[{}]: {}: {}".format(url, len(batch), type(exc).__name__, exc))
                LOG.warning("getPVStatus batch failed for %s (%d PVs): %s", url, len(batch), exc)

    if not any(source_successes.values()):
        raise ArchiverStatusError("Unable to query getPVStatus: {}".format("; ".join(errors)))
    for url in urls:
        LOG.info(
            "getPVStatus %s returned status for %d PVs across %d/%d successful batches",
            url, len(per_source[url]), source_successes[url], len(batches),
        )

    merged = {}
    for pvname in names:
        statuses = []
        connections = []
        appliances = []
        for url in urls:
            item = per_source[url].get(pvname)
            if not item:
                continue
            if item.get("status"):
                statuses.append(item["status"])
            if item.get("connection_state") is not None:
                connections.append(item["connection_state"])
            if item.get("appliance"):
                appliances.append(item["appliance"])

        # These endpoints may represent different appliances/clusters.  A PV
        # can therefore be "Not being archived" on one source while another
        # source reports it as actively archived.  Any non-excluded status wins:
        # the PV must only be withheld when every returned status is one of the
        # three operator-defined exclusion states.
        unique_statuses = tuple(sorted(set(statuses)))
        active_statuses = tuple(status for status in unique_statuses if status not in EXCLUDED_STATUSES)
        excluded_status = ""
        if unique_statuses and not active_statuses:
            for candidate in STATUS_PRIORITY:
                if candidate in unique_statuses:
                    excluded_status = candidate
                    break

        connection_state = None
        if True in connections:
            connection_state = True
        elif False in connections:
            connection_state = False

        # A usable getPVStatus classification requires an actual status.  Do
        # not let an appliance name or connectionState alone bypass the status
        # exclusion gate.
        known = bool(unique_statuses)

        merged[pvname] = {
            "statuses": unique_statuses,
            "active_statuses": active_statuses,
            "excluded_status": excluded_status,
            "excluded": bool(excluded_status),
            "connection_state": connection_state,
            "appliances": tuple(sorted(set(appliances))),
            "known": known,
        }
    return merged, tuple(errors)


_CACHE_LOCK = threading.RLock()
_CACHE = {"timestamp": 0.0, "snapshot": None}


def _cache_seconds():
    try:
        return max(0.0, float(os.getenv("TEMP_DASH_ARCHIVER_CACHE_SECONDS", "60")))
    except (TypeError, ValueError):
        return 60.0


def get_temperature_snapshot(force=False):
    """Return cached Archiver discovery + status metadata for temperature PVs."""
    now = time.monotonic()
    with _CACHE_LOCK:
        cached = _CACHE.get("snapshot")
        if not force and cached is not None and now - _CACHE.get("timestamp", 0.0) < _cache_seconds():
            return cached

    all_pvs, all_errors = fetch_all_pvs()
    temp_pvs = temperature_pvs(all_pvs)
    statuses, status_errors = fetch_pv_statuses(temp_pvs)
    excluded = {name for name, item in statuses.items() if item.get("excluded")}
    unknown_status = {name for name in temp_pvs if not (statuses.get(name) or {}).get("known")}
    active = temp_pvs - excluded - unknown_status
    snapshot = {
        "all_pvs": all_pvs,
        "temperature_pvs": temp_pvs,
        "statuses": statuses,
        "excluded_pvs": excluded,
        "unknown_status_pvs": unknown_status,
        "active_pvs": active,
        "errors": tuple(all_errors) + tuple(status_errors),
    }
    with _CACHE_LOCK:
        _CACHE["timestamp"] = time.monotonic()
        _CACHE["snapshot"] = snapshot
    return snapshot


def excluded_status_rows(snapshot, timestamp):
    rows = []
    statuses = (snapshot or {}).get("statuses") or {}
    for pvname in sorted((snapshot or {}).get("excluded_pvs") or ()):
        status = (statuses.get(pvname) or {}).get("excluded_status")
        if status in EXCLUDED_STATUSES:
            rows.append({"timestamp": timestamp, "pvname": pvname, "status": status})
    return rows
