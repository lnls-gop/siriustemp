import csv
import re

from temperature_dashboard.event_log import EventLogger, classify_event


def test_classify_event_matches_alarm_and_thermal_rules():
    connected = {"connected": True, "value": 30.0}
    state, details = classify_event(
        connected,
        {"major_high": 35.0, "minor_high": 28.0, "minor_low": 15.0, "major_low": 10.0},
        "mode_1",
    )
    assert state == "WARNING"
    assert "HI" in details

    state, details = classify_event(
        connected,
        {"thermal_min": 20.0, "thermal_max": 29.0},
        "mode_2",
    )
    assert state == "ALARM"
    assert "TR Max" in details

    assert classify_event({"connected": False, "value": None}, {}, "mode_1")[0] == "OFFLINE"


class FakeMonitor:
    def __init__(self, state):
        self.state = state
        self.ensured = None
        self.listeners = []

    def add_listener(self, callback):
        self.listeners.append(callback)

    def remove_listener(self, callback):
        if callback in self.listeners:
            self.listeners.remove(callback)

    def ensure_pvs(self, names):
        self.ensured = tuple(names)

    def state_for(self, names):
        return {name: dict(self.state[name]) for name in names}


class FakeSettings:
    def __init__(self, data):
        self.data = data

    def get(self):
        return self.data


def test_event_logger_records_only_state_transitions(tmp_path):
    pv = "TEST:PV"
    selection = "TEST::SUB"
    monitor = FakeMonitor({pv: {"pvname": pv, "connected": True, "value": 30.0}})
    settings = FakeSettings({
        "operation_modes": {selection: "mode_1"},
        "limits": {selection: {"minor_high": 25.0, "major_high": 35.0}},
        "pv_alarms": {},
        "pv_thermal": {},
    })
    path = tmp_path / "events.csv"
    logger = EventLogger(monitor, settings, {pv: [selection]}, str(path), startup_grace=0)

    logger._evaluate((pv,))
    logger._evaluate((pv,))  # same WARNING must not be duplicated
    monitor.state[pv]["value"] = 40.0
    logger._evaluate((pv,))
    monitor.state[pv].update(connected=False, value=None)
    logger._evaluate((pv,))

    rows = list(csv.DictReader(path.open(encoding="utf-8")))
    assert [row["event"] for row in rows] == ["WARNING", "ALARM", "OFFLINE"]
    assert all(row["selection"] == selection for row in rows)
    assert all(row["pvname"] == pv for row in rows)
    assert rows[0]["timestamp"]
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}", rows[0]["timestamp"])
    assert "T" not in rows[0]["timestamp"] and "+" not in rows[0]["timestamp"]


def test_event_log_rotation_compression_and_combined_export(tmp_path):
    pv = "TEST:PV"
    selection = "TEST::SUB"
    monitor = FakeMonitor({pv: {"pvname": pv, "connected": True, "value": 42.0}})
    settings = FakeSettings({
        "operation_modes": {selection: "mode_1"},
        "limits": {selection: {"major_high": 40.0}},
        "pv_alarms": {},
        "pv_thermal": {},
    })
    path = tmp_path / "events.csv"
    logger = EventLogger(
        monitor,
        settings,
        {pv: [selection]},
        str(path),
        startup_grace=0,
        max_bytes=1024,
        retention_days=90,
        max_total_bytes=1024 * 1024,
    )

    # Write enough transition rows directly to force at least one compressed rollover.
    for index in range(40):
        logger._append(
            "ALARM",
            selection,
            pv,
            {"connected": True, "value": 42.0 + index / 100.0},
            "mode_1",
            "PV >= HIHI (40 °C) test row {}".format(index),
        )

    archives = list(tmp_path.glob("events.*.csv.gz"))
    assert archives, "event log must rotate into compressed .csv.gz archives"
    assert path.exists(), "active event CSV must continue after rotation"

    csv_export = "".join(logger.iter_export("csv"))
    assert csv_export.startswith("\ufefftimestamp,event,selection,pvname,value,mode,details")
    assert csv_export.count("TEST:PV") == 40

    txt_export = "".join(logger.iter_export("txt"))
    assert "SiriusTemp - EVENT LOG" in txt_export
    assert txt_export.count("TEST:PV") == 40


def test_event_log_export_normalizes_legacy_timezone_timestamps(tmp_path):
    pv = "TEST:PV"
    selection = "TEST::SUB"
    monitor = FakeMonitor({pv: {"pvname": pv, "connected": True, "value": 20.0}})
    settings = FakeSettings({
        "operation_modes": {selection: "mode_1"},
        "limits": {selection: {}},
        "pv_alarms": {},
        "pv_thermal": {},
    })
    path = tmp_path / "events.csv"
    path.write_text(
        "timestamp,event,selection,pvname,value_c,mode,details\n"
        "2026-10-22T21:40:40-03:00,ALARM,TEST::SUB,TEST:PV,42.0,ALARMS,legacy\n",
        encoding="utf-8",
    )
    logger = EventLogger(monitor, settings, {pv: [selection]}, str(path), startup_grace=0)

    csv_export = "".join(logger.iter_export("csv"))
    txt_export = "".join(logger.iter_export("txt"))
    assert "2026-10-22 21:40:40" in csv_export
    assert "2026-10-22 21:40:40" in txt_export
    assert "2026-10-22T21:40:40-03:00" not in csv_export
    assert "2026-10-22T21:40:40-03:00" not in txt_export


def test_event_log_new_schema_value_precision_and_offline_mode(tmp_path):
    pv = "TEST:PV"
    selection = "TEST::SUB"
    monitor = FakeMonitor({pv: {"pvname": pv, "connected": False, "value": None}})
    settings = FakeSettings({
        "operation_modes": {selection: "mode_1"},
        "limits": {selection: {}},
        "pv_alarms": {},
        "pv_thermal": {},
    })
    path = tmp_path / "events.csv"
    logger = EventLogger(monitor, settings, {pv: [selection]}, str(path), startup_grace=0)
    logger._append("OFFLINE", selection, pv, {"connected": False, "value": None}, "mode_1", "Channel Access disconnected")
    rows = list(csv.DictReader(path.open(encoding="utf-8")))
    assert list(rows[0]) == ["timestamp", "event", "selection", "pvname", "value", "mode", "details"]
    assert rows[0]["value"] == ""
    assert rows[0]["mode"] == ""
    exported = "".join(logger.iter_export("csv"))
    assert exported.startswith("\ufefftimestamp,event,selection,pvname,value,mode,details")


def test_event_log_values_are_three_decimals(tmp_path):
    pv = "TEST:PV"
    selection = "TEST::SUB"
    monitor = FakeMonitor({pv: {"pvname": pv, "connected": True, "value": 21.23456}})
    settings = FakeSettings({
        "operation_modes": {selection: "mode_1"},
        "limits": {selection: {}},
        "pv_alarms": {},
        "pv_thermal": {},
    })
    path = tmp_path / "events.csv"
    logger = EventLogger(monitor, settings, {pv: [selection]}, str(path), startup_grace=0)
    logger._append("ALARM", selection, pv, {"connected": True, "value": 21.23456}, "mode_1", "test")
    rows = list(csv.DictReader(path.open(encoding="utf-8")))
    assert rows[0]["value"] == "21.235"
