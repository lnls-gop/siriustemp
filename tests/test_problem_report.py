from datetime import datetime

from temperature_dashboard.problem_report import (
    PROBLEM_HEADER,
    build_problem_rows,
    classify_value,
    iter_export,
)


def test_problem_value_boundaries():
    assert classify_value(0.0) == "SENSOR FAULT/ IOC DISCONNECTED"
    assert classify_value(1.0) == "SENSOR FAULT/ IOC DISCONNECTED"
    assert classify_value(1.001) is None
    assert classify_value(199.999) is None
    assert classify_value(200.0) == "Possible configuration error/calibration coefficients"
    assert classify_value(410.0) == "Possible configuration error/calibration coefficients"
    assert classify_value(410.0001) == "SENSOR / HARDWARE FAULT"
    assert classify_value(500.0) == "SENSOR / HARDWARE FAULT"


def test_none_value_is_disconnected_only_when_archiver_confirms_false():
    names = {"PV:TRUE", "PV:FALSE", "PV:UNKNOWN", "PV:LOW"}
    statuses = {
        "PV:TRUE": {"connection_state": True},
        "PV:FALSE": {"connection_state": False},
        "PV:UNKNOWN": {"connection_state": None},
        "PV:LOW": {"connection_state": True},
    }
    values = {
        "PV:TRUE": None,
        "PV:FALSE": None,
        "PV:UNKNOWN": None,
        "PV:LOW": 0.5,
    }
    rows = build_problem_rows(
        names,
        statuses,
        value_reader=lambda _names: values,
        now=datetime(2026, 11, 2, 19, 30, 0),
    )
    by_pv = {row["pvname"]: row for row in rows}
    assert set(by_pv) == {"PV:FALSE", "PV:LOW"}
    assert by_pv["PV:FALSE"] == {
        "timestamp": "2026-11-02 19:30:00",
        "pvname": "PV:FALSE",
        "value": "",
        "problem": "Channel Access disconnected",
    }
    assert by_pv["PV:LOW"]["value"] == "0.500"
    assert by_pv["PV:LOW"]["problem"] == "SENSOR FAULT/ IOC DISCONNECTED"


def test_problem_export_has_exact_header_and_utf8_bom():
    rows = [{
        "timestamp": "2026-11-02 19:30:00",
        "pvname": "PV:TEMP",
        "value": "419.828",
        "problem": "SENSOR / HARDWARE FAULT",
    }]
    csv_text = "".join(iter_export(rows, PROBLEM_HEADER, "csv"))
    assert csv_text.startswith("\ufefftimestamp,pvname,value,problem")
    txt_text = "".join(iter_export(rows, PROBLEM_HEADER, "txt", "TEST"))
    assert "timestamp | pvname | value | problem" in txt_text



def test_bounded_reader_uses_direct_caget_many_with_retry(monkeypatch):
    import temperature_dashboard.problem_report as problem_report

    calls = []

    class FakeCA:
        @staticmethod
        def initialize_libca():
            calls.append("initialize")

        @staticmethod
        def use_initial_context():
            calls.append("context")

    class FakeEpics:
        ca = FakeCA()

        @staticmethod
        def caget_many(names, timeout=None, connection_timeout=None):
            names = tuple(names)
            calls.append((names, timeout, connection_timeout))
            if names == ("PV:A", "PV:B", "PV:C"):
                return [12.5, None, 0.5]
            assert names == ("PV:B",)
            return [22.25]

    monkeypatch.setattr(problem_report, "epics", FakeEpics())
    result = problem_report.read_values_bounded(["PV:A", "PV:B", "PV:C"])
    assert result == {"PV:A": 12.5, "PV:B": 22.25, "PV:C": 0.5}
    assert len(calls) >= 4


def test_confirmed_disconnect_is_not_sent_to_ca_reader():
    names = {"PV:OFF", "PV:OK"}
    statuses = {
        "PV:OFF": {"connection_state": False},
        "PV:OK": {"connection_state": True},
    }
    seen = []

    def reader(ca_names):
        seen.extend(ca_names)
        return {"PV:OK": 25.0}

    rows = build_problem_rows(
        names,
        statuses,
        value_reader=reader,
        now=datetime(2026, 11, 2, 20, 0, 0),
    )
    assert seen == ["PV:OK"]
    assert rows == [{
        "timestamp": "2026-11-02 20:00:00",
        "pvname": "PV:OFF",
        "value": "",
        "problem": "Channel Access disconnected",
    }]
