#!/usr/bin/env python3
"""Installation sanity check for the operator host."""

import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, ROOT)


def main():
    print("Python:", sys.version.split()[0])
    if sys.version_info[:2] not in ((3, 10), (3, 11)):
        print("WARNING: use Python 3.10 (Docker) or 3.11 (FAC6 native test)")

    import flask
    import epics
    import simple_websocket

    from temperature_dashboard.pv_config import (
        MAIN_BLOCKS, PV_COUNT, UNIQUE_PV_COUNT, all_pvs, monitorable_keys, unique_pvs
    )
    from temperature_dashboard.epics_monitor import _temperature_text
    from temperature_dashboard.event_log import classify_event
    from temperature_dashboard.settings_store import validate_display

    print("Flask:", flask.__version__)
    print("PyEpics:", epics.__version__)
    print("simple-websocket:", getattr(simple_websocket, "__version__", "installed"))
    print("Systems:", len(MAIN_BLOCKS))
    print("Monitorable selections:", len(monitorable_keys()))
    print("Configured PV entries:", PV_COUNT)
    print("Unique EPICS channels:", UNIQUE_PV_COUNT)

    vendor = os.path.join(ROOT, "static", "vendor", "echarts.min.js")
    if not os.path.exists(vendor) or os.path.getsize(vendor) < 400000:
        raise SystemExit("ERROR: ECharts vendor asset is missing or invalid: {}".format(vendor))
    print("ECharts asset:", os.path.getsize(vendor), "bytes")

    if (
        PV_COUNT != 1672
        or UNIQUE_PV_COUNT != 1670
        or len(unique_pvs()) != 1670
        or len(monitorable_keys()) != 47
    ):
        raise SystemExit("ERROR: embedded PV configuration failed validation")
    if _temperature_text(23.129) != "23.12" or _temperature_text(-7.899) != "-7.89":
        raise SystemExit("ERROR: two-decimal truncation validation failed")
    print("Temperature precision: 2 decimals, truncation OK")

    sample_pv = all_pvs()[0]
    display = validate_display({
        "show_bar_values": False,
        "alarm_sound_enabled": False,
        "alarm_sound": "pulse",
        "pv_aliases": {sample_pv: "Operator alias"},
    })
    if (
        display["show_bar_values"]
        or display["alarm_sound_enabled"]
        or display["alarm_sound"] != "builtin:pulse"
        or display["pv_aliases"].get(sample_pv) != "Operator alias"
    ):
        raise SystemExit("ERROR: local graph controls / PV alias validation failed")
    thermal_state, _ = classify_event(
        {"connected": True, "value": 31.0},
        {"thermal_min": 20.0, "thermal_max": 30.0},
        "mode_2",
    )
    if thermal_state != "ALARM":
        raise SystemExit("ERROR: event logger thermal classification failed")
    for asset in ("audio_on.png", "audio_mute.png"):
        path = os.path.join(ROOT, "static", "img", asset)
        if not os.path.exists(path) or os.path.getsize(path) < 1000:
            raise SystemExit("ERROR: alarm audio icon is missing: {}".format(path))
    print("Alarm audio icons: OK")
    print("Local graph controls/event logger: OK")
    print("Verification: OK")


if __name__ == "__main__":
    main()
