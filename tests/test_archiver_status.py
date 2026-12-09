import json

import pytest

from temperature_dashboard import archiver_status


class FakeResponse:
    def __init__(self, payload, status=200):
        self.payload = payload
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self):
        return json.dumps(self.payload).encode("utf-8")


def test_temperature_regexes_are_case_sensitive():
    assert archiver_status.is_temperature_pv_name("UA-CB1:HD-TempSensor-CP1In:Temp-Mon")
    assert archiver_status.is_temperature_pv_name("TEST:Temperature")
    assert archiver_status.is_temperature_pv_name("TEST:TEMP_SENSOR")
    assert archiver_status.is_temperature_pv_name("TEST:temp1")
    assert not archiver_status.is_temperature_pv_name("TEST:temperature")
    assert not archiver_status.is_temperature_pv_name("TEST:TempState-Mon")
    assert not archiver_status.is_temperature_pv_name("TEST:TempSwitch-Mon")


def test_fetch_all_pvs_uses_remaining_source_when_one_fails(monkeypatch):
    payloads = {
        "https://good/all": ["PV:A", {"pvName": "PV:B"}],
    }

    def fake_urlopen(request, timeout, context):
        if request.full_url == "https://bad/all":
            raise OSError("offline")
        return FakeResponse(payloads[request.full_url])

    monkeypatch.setattr(archiver_status.urllib.request, "urlopen", fake_urlopen)
    result, errors = archiver_status.fetch_all_pvs(("https://bad/all", "https://good/all"))
    assert result == {"PV:A", "PV:B"}
    assert len(errors) == 1


def test_fetch_all_pvs_fails_only_when_all_sources_fail(monkeypatch):
    def fake_urlopen(request, timeout, context):
        raise OSError("offline")

    monkeypatch.setattr(archiver_status.urllib.request, "urlopen", fake_urlopen)
    with pytest.raises(archiver_status.ArchiverStatusError):
        archiver_status.fetch_all_pvs(("https://bad1/all", "https://bad2/all"))


def test_status_merge_excludes_requested_states_and_true_connection_wins(monkeypatch):
    def fake_status_batch(url, names):
        result = {}
        for name in names:
            if name == "PV:PAUSED":
                result[name] = {"status": "Paused", "connection_state": None, "appliance": "A"}
            elif name == "PV:ASSIGNED":
                result[name] = {"status": "Appliance assigned", "connection_state": None, "appliance": "A"}
            elif name == "PV:NOTARCH":
                result[name] = {"status": "Not being archived", "connection_state": None, "appliance": ""}
            elif name == "PV:CONNECTED":
                result[name] = {
                    "status": "Being archived",
                    "connection_state": url.endswith("one") is False,
                    "appliance": "A",
                }
            elif name == "PV:MIXED":
                result[name] = {
                    "status": "Not being archived" if url.endswith("one") else "Being archived",
                    "connection_state": None if url.endswith("one") else True,
                    "appliance": "A",
                }
            elif name == "PV:DISCONNECTED":
                result[name] = {"status": "Being archived", "connection_state": False, "appliance": "A"}
        return result

    monkeypatch.setattr(archiver_status, "_fetch_status_batch", fake_status_batch)
    names = ["PV:PAUSED", "PV:ASSIGNED", "PV:NOTARCH", "PV:CONNECTED", "PV:DISCONNECTED", "PV:MIXED"]
    statuses, _errors = archiver_status.fetch_pv_statuses(names, ("https://source/one", "https://source/two"))
    assert statuses["PV:PAUSED"]["excluded_status"] == "Paused"
    assert statuses["PV:ASSIGNED"]["excluded_status"] == "Appliance assigned"
    assert statuses["PV:NOTARCH"]["excluded_status"] == "Not being archived"
    assert statuses["PV:CONNECTED"]["excluded"] is False
    assert statuses["PV:CONNECTED"]["connection_state"] is True
    assert statuses["PV:DISCONNECTED"]["connection_state"] is False
    assert statuses["PV:MIXED"]["excluded"] is False
    assert statuses["PV:MIXED"]["active_statuses"] == ("Being archived",)


def test_temperature_snapshot_excludes_statuses_and_unknown(monkeypatch):
    all_pvs = {
        "TEST:Temperature",
        "TEST:TEMP_A",
        "TEST:TEMP_B",
        "TEST:TEMP_C",
        "OTHER:PV",
    }
    monkeypatch.setattr(archiver_status, "fetch_all_pvs", lambda: (all_pvs, ()))

    def fake_statuses(names):
        return {
            "TEST:Temperature": {"known": True, "excluded": False, "excluded_status": "", "connection_state": True},
            "TEST:TEMP_A": {"known": True, "excluded": True, "excluded_status": "Paused", "connection_state": None},
            "TEST:TEMP_B": {"known": True, "excluded": True, "excluded_status": "Not being archived", "connection_state": None},
            # TEMP_C deliberately absent -> unknown status -> withheld from scan
        }, ()

    monkeypatch.setattr(archiver_status, "fetch_pv_statuses", fake_statuses)
    snapshot = archiver_status.get_temperature_snapshot(force=True)
    assert snapshot["active_pvs"] == {"TEST:Temperature"}
    assert snapshot["excluded_pvs"] == {"TEST:TEMP_A", "TEST:TEMP_B"}
    assert snapshot["unknown_status_pvs"] == {"TEST:TEMP_C"}


def test_status_payload_normalizes_period_and_connection_state():
    parsed = archiver_status._parse_status_payload([
        {"pvName": "PV:1", "status": "Not being archived.", "connectionState": None},
        {"pvName": "PV:2", "status": "Being archived", "connectionState": "true"},
    ])
    assert parsed["PV:1"]["status"] == "Not being archived"
    assert parsed["PV:2"]["connection_state"] is True


def test_all_three_operator_statuses_are_excluded_before_problem_scan(monkeypatch):
    all_pvs = {
        "TEST:TEMP_ACTIVE",
        "TEST:TEMP_PAUSED",
        "TEST:TEMP_ASSIGNED",
        "TEST:TEMP_NOTARCH",
    }
    monkeypatch.setattr(archiver_status, "fetch_all_pvs", lambda: (all_pvs, ()))

    def fake_statuses(names):
        return {
            "TEST:TEMP_ACTIVE": {
                "known": True,
                "excluded": False,
                "excluded_status": "",
                "connection_state": True,
            },
            "TEST:TEMP_PAUSED": {
                "known": True,
                "excluded": True,
                "excluded_status": "Paused",
                "connection_state": None,
            },
            "TEST:TEMP_ASSIGNED": {
                "known": True,
                "excluded": True,
                "excluded_status": "Appliance assigned",
                "connection_state": None,
            },
            "TEST:TEMP_NOTARCH": {
                "known": True,
                "excluded": True,
                "excluded_status": "Not being archived",
                "connection_state": None,
            },
        }, ()

    monkeypatch.setattr(archiver_status, "fetch_pv_statuses", fake_statuses)
    snapshot = archiver_status.get_temperature_snapshot(force=True)
    assert snapshot["active_pvs"] == {"TEST:TEMP_ACTIVE"}
    assert snapshot["excluded_pvs"] == {
        "TEST:TEMP_PAUSED",
        "TEST:TEMP_ASSIGNED",
        "TEST:TEMP_NOTARCH",
    }
