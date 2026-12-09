from temperature_dashboard.pv_config import (
    DEFAULT_LIMITS,
    MAIN_BLOCKS,
    PV_COUNT,
    UNIQUE_PV_COUNT,
    all_pvs,
    monitorable_keys,
    pvs_for_selection,
    unique_pvs,
)

EXPECTED_MAIN = ("LI", "TB", "BO", "TS", "SI", "IA", "PULSED SYSTEMS", "INFRA", "RF")


def test_config_shape():
    assert MAIN_BLOCKS == EXPECTED_MAIN
    assert PV_COUNT == 1672
    assert len(all_pvs()) == 1672
    assert UNIQUE_PV_COUNT == 1670
    assert len(unique_pvs()) == 1670
    assert len(set(all_pvs())) == 1670
    assert len(monitorable_keys()) == 47
    assert "setpoint" in DEFAULT_LIMITS
    assert DEFAULT_LIMITS["setpoint"] is None


def test_new_subsystems_and_expanded_graphs():
    assert len(pvs_for_selection("INFRA", "POWER SUPPLY ROOM")) == 9
    assert len(pvs_for_selection("INFRA", "SIRIUS ROOMS")) == 7
    assert len(pvs_for_selection("SI", "ID")) == 44
    assert len(pvs_for_selection("SI", "VACUUM CHAMBER")) == 387
    assert len(pvs_for_selection("SI", "FRONT-END")) == 232
    assert len(pvs_for_selection("SI", "DIPOLES VACUUM CHAMBER")) == 39
    assert len(pvs_for_selection("SI", "STORAGE RING TUNNEL")) == 39


def test_reused_room_pvs_are_intentional_graph_placements():
    for pvname in (
        "RA-RaSIA02:RF-THSensor:Temp-Mon",
        "RA-RaSIB02:RF-THSensor:Temp-Mon",
    ):
        assert pvname in pvs_for_selection("INFRA", "SIRIUS ROOMS")
        assert pvname in pvs_for_selection("RF", "RF ROOM")
        assert all_pvs().count(pvname) == 2
        assert unique_pvs().count(pvname) == 1


def test_exclusion_spreadsheet_is_applied():
    assert "SI-02SB:VA-PT100-CAV1:Temp-Mon" not in pvs_for_selection("SI", "VACUUM CHAMBER")
    assert "SI-05BCFE:VA-PT100-ED2:Temp-Mon" not in pvs_for_selection("SI", "FRONT-END")
    assert "SI-16SB:VA-PT100-OND01:Temp-Mon" not in pvs_for_selection("SI", "ID")
    assert "SI-13B1B:VA-PT100-MD:Temp-Mon" not in pvs_for_selection("SI", "DIPOLES VACUUM CHAMBER")
    assert "SI-17M1:CO-PT100-Ambient:Temp-Mon" not in pvs_for_selection("SI", "STORAGE RING TUNNEL")
