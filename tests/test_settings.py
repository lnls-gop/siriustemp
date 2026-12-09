from temperature_dashboard.settings_store import SettingsStore
from temperature_dashboard.pv_config import all_pvs, monitorable_keys


def test_setpoint_persists(tmp_path):
    key = monitorable_keys()[0]
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))
    updated = store.update(selection=key, limits={"setpoint": 25.5})
    assert updated["limits"][key]["setpoint"] == 25.5
    reloaded = SettingsStore(str(path)).get()
    assert reloaded["limits"][key]["setpoint"] == 25.5


def test_thermal_range_persists_and_brackets_setpoint(tmp_path):
    key = monitorable_keys()[0]
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))
    store.update(selection=key, operation_mode="mode_2")
    updated = store.update(selection=key, limits={
        "setpoint": 25.0,
        "thermal_min": 5.0,
        "thermal_max": 65.0,
    })
    assert updated["limits"][key]["thermal_min"] == 5.0
    assert updated["limits"][key]["thermal_max"] == 65.0
    reloaded = SettingsStore(str(path)).get()
    assert reloaded["limits"][key]["setpoint"] == 25.0
    assert reloaded["limits"][key]["thermal_min"] == 5.0
    assert reloaded["limits"][key]["thermal_max"] == 65.0


def test_thermal_range_validation(tmp_path):
    import pytest

    key = monitorable_keys()[0]
    store = SettingsStore(str(tmp_path / "settings.json"))
    store.update(selection=key, operation_mode="mode_2")
    # Setpoint by itself is allowed and leaves thermal colouring disabled.
    store.update(selection=key, limits={"setpoint": 25.0})

    with pytest.raises(ValueError, match="TR Min and TR Max"):
        store.update(selection=key, limits={"setpoint": 25.0, "thermal_min": 5.0})

    with pytest.raises(ValueError, match="Setpoint is required"):
        store.update(selection=key, limits={"thermal_min": 5.0, "thermal_max": 65.0})

    with pytest.raises(ValueError, match="Min < Setpoint < Max"):
        store.update(selection=key, limits={"setpoint": 70.0, "thermal_min": 5.0, "thermal_max": 65.0})


def test_alarm_thresholds_may_equal_temperature_range_edges(tmp_path):
    key = monitorable_keys()[0]
    store = SettingsStore(str(tmp_path / "settings.json"))
    updated = store.update(selection=key, limits={
        "bottom_limit": 10.0,
        "major_low": 10.0,
        "minor_low": 15.0,
        "minor_high": 25.0,
        "major_high": 30.0,
        "top_limit": 30.0,
    })
    limits = updated["limits"][key]
    assert limits["major_low"] == limits["bottom_limit"] == 10.0
    assert limits["major_high"] == limits["top_limit"] == 30.0


def test_word_style_font_sizes_and_legacy_migration(tmp_path):
    from temperature_dashboard.settings_store import SettingsStore

    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))
    updated = store.update(appearance={
        "font_family": "Arial, Helvetica, sans-serif",
        "font_scale": 14,
    })
    assert updated["appearance"]["font_scale"] == 14

    # Legacy percentage/multiplier form maps to the nearest
    # conventional point-size preset instead of being treated as 1.45 pt.
    updated = store.update(appearance={
        "font_family": "Arial, Helvetica, sans-serif",
        "font_scale": 1.45,
    })
    assert updated["appearance"]["font_scale"] == 16


def test_axis_pv_fields_are_local_per_chart(tmp_path):
    keys = monitorable_keys()[:2]
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))

    updated = store.update(
        selection=keys[0],
        display={"axis_pv_fields": ["first", "last"], "axis_label_gap": 3},
    )
    assert updated["display"][keys[0]]["axis_pv_fields"] == ["first", "last"]
    assert updated["display"][keys[0]]["axis_label_gap"] == 3
    # A different chart keeps its independent defaults.
    assert updated["display"][keys[1]]["axis_pv_fields"] == ["first", "middle", "last"]
    assert updated["display"][keys[1]]["axis_label_gap"] == 1

    reloaded = SettingsStore(str(path)).get()
    assert reloaded["display"][keys[0]]["axis_pv_fields"] == ["first", "last"]
    assert reloaded["display"][keys[0]]["axis_label_gap"] == 3


def test_show_bar_values_is_local_per_chart_and_persists(tmp_path):
    keys = monitorable_keys()[:2]
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))

    updated = store.update(
        selection=keys[0],
        display={
            "axis_pv_fields": ["first", "middle", "last"],
            "axis_label_gap": 1,
            "show_bar_values": False,
        },
    )
    assert updated["display"][keys[0]]["show_bar_values"] is False
    assert updated["display"][keys[1]]["show_bar_values"] is True

    reloaded = SettingsStore(str(path)).get()
    assert reloaded["display"][keys[0]]["show_bar_values"] is False
    assert reloaded["display"][keys[1]]["show_bar_values"] is True


def test_axis_pv_fields_empty_and_gap_validation(tmp_path):
    key = monitorable_keys()[0]
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))
    updated = store.update(
        selection=key,
        display={"axis_pv_fields": [], "axis_label_gap": 0},
    )
    assert updated["display"][key]["axis_pv_fields"] == ["first", "middle", "last"]
    assert updated["display"][key]["axis_label_gap"] == 1


def test_legacy_global_axis_fields_migrate_to_each_chart(tmp_path):
    import json

    keys = monitorable_keys()
    path = tmp_path / "settings.json"
    path.write_text(json.dumps({
        "appearance": {
            "font_family": "Arial, Helvetica, sans-serif",
            "font_scale": 11,
            "axis_pv_fields": ["first", "last"],
        },
        "limits": {},
    }), encoding="utf-8")

    loaded = SettingsStore(str(path)).get()
    assert loaded["display"][keys[0]]["axis_pv_fields"] == ["first", "last"]
    assert loaded["display"][keys[-1]]["axis_pv_fields"] == ["first", "last"]
    assert "axis_pv_fields" not in loaded["appearance"]


def test_layout_defaults_and_named_profiles_persist(tmp_path):
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))
    defaults = store.get()["layout"]
    assert defaults["mode"] == "auto"
    assert defaults["profile"] == "monitor_1920x1200"

    updated = store.update(layout={
        "mode": "manual",
        "profile": "tv_uhd",
        # Named presets are canonical; arbitrary client values are ignored.
        "ui_scale": 0.7,
        "max_columns": 6,
        "panel_min_width": 320,
        "chart_height": 300,
    })
    assert updated["layout"] == {
        "mode": "manual",
        "profile": "tv_uhd",
        "ui_scale": 1.55,
        "max_columns": 3,
        "panel_min_width": 820,
        "chart_height": 720,
    }
    assert SettingsStore(str(path)).get()["layout"] == updated["layout"]


def test_full_hd_named_profile_persists(tmp_path):
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))

    layout = store.update(layout={
        "mode": "manual",
        "profile": "full_hd_1920x1080",
    })["layout"]

    assert layout == {
        "mode": "manual",
        "profile": "full_hd_1920x1080",
        "ui_scale": 1.00,
        "max_columns": 2,
        "panel_min_width": 560,
        "chart_height": 430,
    }


def test_custom_layout_is_bounded_and_persists(tmp_path):
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))
    updated = store.update(layout={
        "mode": "manual",
        "profile": "custom",
        "ui_scale": 9,
        "max_columns": 99,
        "panel_min_width": 100,
        "chart_height": 9999,
    })["layout"]
    assert updated == {
        "mode": "manual",
        "profile": "custom",
        "ui_scale": 2.0,
        "max_columns": 6,
        "panel_min_width": 320,
        "chart_height": 1800,
    }


def test_legacy_dual_layout_migrates_to_custom(tmp_path):
    import json

    path = tmp_path / "settings.json"
    path.write_text(json.dumps({
        "layout": {
            "mode": "manual",
            "profile": "dual_1920x1200",
            "ui_scale": 1.10,
            "max_columns": 4,
            "panel_min_width": 720,
            "chart_height": 460,
        }
    }), encoding="utf-8")
    layout = SettingsStore(str(path)).get()["layout"]
    assert layout == {
        "mode": "manual",
        "profile": "custom",
        "ui_scale": 1.10,
        "max_columns": 4,
        "panel_min_width": 720,
        "chart_height": 460,
    }


def test_named_layout_can_revert_from_uhd_to_monitor(tmp_path):
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))

    uhd = store.update(layout={
        "mode": "manual",
        "profile": "tv_uhd",
    })["layout"]
    assert uhd["profile"] == "tv_uhd"
    assert uhd["ui_scale"] == 1.55
    assert uhd["chart_height"] == 720

    monitor = store.update(layout={
        "mode": "manual",
        "profile": "monitor_1920x1200",
        # Stale UHD values from a client must never win over the named preset.
        "ui_scale": uhd["ui_scale"],
        "max_columns": uhd["max_columns"],
        "panel_min_width": uhd["panel_min_width"],
        "chart_height": uhd["chart_height"],
    })["layout"]
    assert monitor == {
        "mode": "manual",
        "profile": "monitor_1920x1200",
        "ui_scale": 1.08,
        "max_columns": 2,
        "panel_min_width": 620,
        "chart_height": 480,
    }
    assert SettingsStore(str(path)).get()["layout"] == monitor


def test_per_pv_thermal_override_persists_and_resets(tmp_path):
    pvname = all_pvs()[0]
    from temperature_dashboard.settings_store import _selection_for_pv
    key = _selection_for_pv(pvname)
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))
    store.update(selection=key, operation_mode="mode_2")

    updated = store.update(
        pvname=pvname,
        pv_thermal={"thermal_min": 10.0, "setpoint": 25.0, "thermal_max": 40.0},
    )
    assert updated["pv_thermal"][pvname] == {
        "thermal_min": 10.0,
        "setpoint": 25.0,
        "thermal_max": 40.0,
    }
    assert SettingsStore(str(path)).get()["pv_thermal"][pvname]["setpoint"] == 25.0

    reset = store.update(pvname=pvname, clear_pv_thermal=True)
    assert pvname not in reset["pv_thermal"]


def test_per_pv_thermal_override_allows_setpoint_only_and_validates_optional_range(tmp_path):
    import pytest

    pvname = all_pvs()[0]
    from temperature_dashboard.settings_store import _selection_for_pv
    key = _selection_for_pv(pvname)
    store = SettingsStore(str(tmp_path / "settings.json"))
    store.update(selection=key, operation_mode="mode_2")

    updated = store.update(pvname=pvname, pv_thermal={"setpoint": 25.0})
    assert updated["pv_thermal"][pvname] == {
        "setpoint": 25.0,
        "thermal_min": None,
        "thermal_max": None,
    }

    with pytest.raises(ValueError, match="TR Min and TR Max"):
        store.update(pvname=pvname, pv_thermal={"setpoint": 25.0, "thermal_min": 10.0})

    with pytest.raises(ValueError, match="Min < Setpoint < Max"):
        store.update(
            pvname=pvname,
            pv_thermal={"thermal_min": 30.0, "setpoint": 25.0, "thermal_max": 40.0},
        )


def test_per_pv_thermal_rejects_unknown_pv(tmp_path):
    import pytest

    store = SettingsStore(str(tmp_path / "settings.json"))
    with pytest.raises(ValueError, match="unknown PV"):
        store.update(
            pvname="NOT:A:REAL:PV",
            pv_thermal={"thermal_min": 10.0, "setpoint": 25.0, "thermal_max": 40.0},
        )


def test_operation_mode_is_per_chart_and_persists(tmp_path):
    keys = monitorable_keys()[:2]
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))
    assert store.get()["operation_modes"][keys[0]] == "mode_1"
    assert store.get()["operation_modes"][keys[1]] == "mode_1"

    updated = store.update(selection=keys[0], operation_mode="mode_2")
    assert updated["operation_modes"][keys[0]] == "mode_2"
    assert updated["operation_modes"][keys[1]] == "mode_1"

    reloaded = SettingsStore(str(path)).get()
    assert reloaded["operation_modes"][keys[0]] == "mode_2"
    assert reloaded["operation_modes"][keys[1]] == "mode_1"


def test_operation_mode_requires_selection(tmp_path):
    import pytest

    store = SettingsStore(str(tmp_path / "settings.json"))
    with pytest.raises(ValueError, match="selection is required"):
        store.update(operation_mode="mode_2")


def test_alarms_mode_blocks_setpoint_outside_configured_alarm_band(tmp_path):
    import pytest

    key = monitorable_keys()[0]
    store = SettingsStore(str(tmp_path / "settings.json"))
    base = {
        "major_low": 10.0,
        "minor_low": 15.0,
        "minor_high": 25.0,
        "major_high": 30.0,
    }

    with pytest.raises(ValueError, match="Setpoint blocked") as exc:
        store.update(selection=key, limits={**base, "setpoint": 12.0})
    assert "LO 15" in str(exc.value)

    with pytest.raises(ValueError, match="Setpoint blocked") as exc:
        store.update(selection=key, limits={**base, "setpoint": 28.0})
    assert "HI 25" in str(exc.value)

    # Equality at the nearest configured low/high threshold is explicitly valid.
    assert store.update(selection=key, limits={**base, "setpoint": 15.0})["limits"][key]["setpoint"] == 15.0
    assert store.update(selection=key, limits={**base, "setpoint": 25.0})["limits"][key]["setpoint"] == 25.0


def test_alarms_mode_preserves_but_does_not_validate_dormant_thermal_range(tmp_path):
    import pytest

    key = monitorable_keys()[0]
    store = SettingsStore(str(tmp_path / "settings.json"))
    updated = store.update(selection=key, limits={
        "major_low": 5.0,
        "minor_low": 10.0,
        "minor_high": 30.0,
        "major_high": 35.0,
        "setpoint": 20.0,
        # Deliberately incomplete dormant TR: ALARMS must ignore it.
        "thermal_min": 15.0,
        "thermal_max": None,
    })
    assert updated["operation_modes"][key] == "mode_1"
    assert updated["limits"][key]["thermal_min"] == 15.0
    assert updated["limits"][key]["thermal_max"] is None

    # The same stored values become active/validated only when THERMAL is enabled.
    with pytest.raises(ValueError, match="Cannot enable THERMAL"):
        store.update(selection=key, operation_mode="mode_2")


def test_thermal_mode_preserves_but_does_not_validate_alarm_order(tmp_path):
    key = monitorable_keys()[0]
    store = SettingsStore(str(tmp_path / "settings.json"))
    updated = store.update(
        selection=key,
        operation_mode="mode_2",
        limits={
            "major_low": 30.0,
            "minor_low": 20.0,
            "minor_high": 10.0,
            "major_high": 5.0,
            "setpoint": 25.0,
            "thermal_min": 15.0,
            "thermal_max": 35.0,
        },
    )
    assert updated["operation_modes"][key] == "mode_2"
    assert updated["limits"][key]["major_high"] == 5.0
    assert updated["limits"][key]["thermal_min"] == 15.0


def test_individual_alarm_override_persists_validates_and_resets(tmp_path):
    import pytest
    from temperature_dashboard.settings_store import _selection_for_pv

    pvname = all_pvs()[0]
    key = _selection_for_pv(pvname)
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))
    store.update(selection=key, limits={"bottom_limit": 0.0, "top_limit": 50.0})

    with pytest.raises(ValueError, match="Setpoint blocked"):
        store.update(pvname=pvname, pv_alarms={
            "setpoint": 28.0, "minor_high": 25.0, "major_high": 30.0,
        })

    updated = store.update(pvname=pvname, pv_alarms={
        "setpoint": 20.0,
        "major_low": 5.0,
        "minor_low": 10.0,
        "minor_high": 25.0,
        "major_high": 30.0,
    })
    assert updated["pv_alarms"][pvname]["setpoint"] == 20.0
    assert updated["pv_alarms"][pvname]["minor_high"] == 25.0
    assert SettingsStore(str(path)).get()["pv_alarms"][pvname]["major_low"] == 5.0

    reset = store.update(pvname=pvname, clear_pv_alarms=True)
    assert pvname not in reset["pv_alarms"]


def test_individual_alarm_thresholds_may_equal_temperature_range_edges(tmp_path):
    from temperature_dashboard.settings_store import _selection_for_pv

    pvname = all_pvs()[0]
    key = _selection_for_pv(pvname)
    store = SettingsStore(str(tmp_path / "settings.json"))
    store.update(selection=key, limits={"bottom_limit": 5.0, "top_limit": 30.0})
    updated = store.update(pvname=pvname, pv_alarms={
        "setpoint": 20.0,
        "major_low": 5.0,
        "minor_low": 10.0,
        "minor_high": 25.0,
        "major_high": 30.0,
    })
    assert updated["pv_alarms"][pvname]["major_low"] == 5.0
    assert updated["pv_alarms"][pvname]["major_high"] == 30.0


def test_individual_editors_are_mode_exclusive(tmp_path):
    import pytest
    from temperature_dashboard.settings_store import _selection_for_pv

    pvname = all_pvs()[0]
    key = _selection_for_pv(pvname)
    store = SettingsStore(str(tmp_path / "settings.json"))

    with pytest.raises(ValueError, match="THERMAL mode"):
        store.update(pvname=pvname, pv_thermal={"setpoint": 20.0, "thermal_min": 10.0, "thermal_max": 30.0})

    store.update(selection=key, operation_mode="mode_2")
    with pytest.raises(ValueError, match="ALARMS mode"):
        store.update(pvname=pvname, pv_alarms={"setpoint": 20.0, "minor_high": 25.0})

    updated = store.update(
        pvname=pvname,
        pv_thermal={"setpoint": 20.0, "thermal_min": 10.0, "thermal_max": 30.0},
    )
    assert updated["pv_thermal"][pvname]["thermal_max"] == 30.0


def test_v130_global_mode_migrates_to_independent_per_chart_modes(tmp_path):
    import json

    keys = monitorable_keys()[:2]
    path = tmp_path / "settings.json"
    path.write_text(json.dumps({"operation_mode": "mode_2"}), encoding="utf-8")
    loaded = SettingsStore(str(path)).get()
    assert loaded["operation_modes"][keys[0]] == "mode_2"
    assert loaded["operation_modes"][keys[1]] == "mode_2"
    assert "operation_mode" not in loaded


def test_v12_setpoint_inside_alarm_band_is_preserved_during_migration(tmp_path):
    import json

    key = monitorable_keys()[0]
    path = tmp_path / "settings.json"
    path.write_text(json.dumps({
        "limits": {
            key: {
                "major_low": 5.0,
                "minor_low": 10.0,
                "minor_high": 30.0,
                "major_high": 40.0,
                "setpoint": 20.0,
            }
        }
    }), encoding="utf-8")
    loaded = SettingsStore(str(path)).get()
    assert loaded["operation_modes"][key] == "mode_1"
    assert loaded["limits"][key]["setpoint"] == 20.0
    assert loaded["limits"][key]["minor_high"] == 30.0
    assert loaded["limits"][key]["major_high"] == 40.0


def test_legacy_colour_range_without_mode_defaults_to_alarms(tmp_path):
    import json

    key = monitorable_keys()[0]
    path = tmp_path / "settings.json"
    path.write_text(json.dumps({
        "limits": {
            key: {
                "setpoint": 20.0,
                "thermal_min": 15.0,
                "thermal_max": 25.0,
                "minor_low": 10.0,
                "minor_high": 30.0,
            }
        }
    }), encoding="utf-8")
    loaded = SettingsStore(str(path)).get()
    assert loaded["operation_modes"][key] == "mode_1"
    assert loaded["limits"][key]["thermal_min"] == 15.0
    assert loaded["limits"][key]["thermal_max"] == 25.0


def test_alarm_audio_preferences_are_local_and_partial_display_updates_preserve_other_fields(tmp_path):
    keys = monitorable_keys()[:2]
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))

    updated = store.update(
        selection=keys[0],
        display={"alarm_sound_enabled": False, "alarm_sound": "pulse"},
    )
    assert updated["display"][keys[0]]["alarm_sound_enabled"] is False
    assert updated["display"][keys[0]]["alarm_sound"] == "builtin:pulse"
    assert updated["display"][keys[0]]["show_bar_values"] is True
    assert updated["display"][keys[1]]["alarm_sound_enabled"] is True
    assert updated["display"][keys[1]]["alarm_sound"] == "builtin:classic"

    # A later interface toggle updates only one field and preserves the selected sound.
    updated = store.update(selection=keys[0], display={"show_bar_values": False})
    assert updated["display"][keys[0]]["show_bar_values"] is False
    assert updated["display"][keys[0]]["alarm_sound_enabled"] is False
    assert updated["display"][keys[0]]["alarm_sound"] == "builtin:pulse"

    reloaded = SettingsStore(str(path)).get()
    assert reloaded["display"][keys[0]]["alarm_sound"] == "builtin:pulse"


def test_alarm_audio_supports_real_files_gain_fallback_and_global_mute(tmp_path):
    key = monitorable_keys()[0]
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))
    updated = store.update(
        selection=key,
        display={
            "alarm_sound": "file:operator_alarm.wav",
            "alarm_fallback": "dual",
            "alarm_gain": 1.75,
        },
        audio={"global_enabled": False},
    )
    assert updated["display"][key]["alarm_sound"] == "file:operator_alarm.wav"
    assert updated["display"][key]["alarm_fallback"] == "dual"
    assert updated["display"][key]["alarm_gain"] == 1.75
    assert updated["audio"]["global_enabled"] is False
    reloaded = SettingsStore(str(path)).get()
    assert reloaded["audio"]["global_enabled"] is False
    assert reloaded["display"][key]["alarm_sound"] == "file:operator_alarm.wav"


def test_x_axis_pv_aliases_are_persisted_per_graph_and_do_not_rename_pvs(tmp_path):
    keys = monitorable_keys()[:2]
    pvname = all_pvs()[0]
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))
    updated = store.update(selection=keys[0], display={"pv_aliases": {pvname: "Cavity cooling inlet"}})
    assert updated["display"][keys[0]]["pv_aliases"][pvname] == "Cavity cooling inlet"
    assert updated["display"][keys[1]]["pv_aliases"] == {}
    assert pvname in all_pvs()
    reloaded = SettingsStore(str(path)).get()
    assert reloaded["display"][keys[0]]["pv_aliases"][pvname] == "Cavity cooling inlet"

    cleared = store.update(selection=keys[0], display={"pv_aliases": {}})
    assert pvname not in cleared["display"][keys[0]]["pv_aliases"]
    reloaded_after_clear = SettingsStore(str(path)).get()
    assert pvname not in reloaded_after_clear["display"][keys[0]]["pv_aliases"]


def test_axis_font_family_and_sizes_are_local_per_chart(tmp_path):
    keys = monitorable_keys()[:2]
    store = SettingsStore(str(tmp_path / "settings.json"))
    updated = store.update(
        selection=keys[0],
        display={
            "font_family": "Verdana, Geneva, sans-serif",
            "x_axis_font_size": 16,
            "y_axis_font_size": 20,
        },
    )
    first = updated["display"][keys[0]]
    second = updated["display"][keys[1]]
    assert first["font_family"] == "Verdana, Geneva, sans-serif"
    assert first["x_axis_font_size"] == 16
    assert first["y_axis_font_size"] == 20
    assert second["font_family"] == "Arial, Helvetica, sans-serif"
    assert second["x_axis_font_size"] == 11
    assert second["y_axis_font_size"] == 11


def test_legacy_global_axis_typography_migrates_to_local_graphs(tmp_path):
    import json

    path = tmp_path / "settings.json"
    path.write_text(json.dumps({
        "appearance": {
            "font_family": "Verdana, Geneva, sans-serif",
            "font_scale": 14,
        },
        "limits": {},
    }), encoding="utf-8")
    loaded = SettingsStore(str(path)).get()
    key = monitorable_keys()[0]
    assert loaded["display"][key]["font_family"] == "Verdana, Geneva, sans-serif"
    assert loaded["display"][key]["x_axis_font_size"] == 14
    assert loaded["display"][key]["y_axis_font_size"] == 14


def test_multiview_axis_typography_is_persisted_separately_from_single_graph(tmp_path):
    key = monitorable_keys()[0]
    path = tmp_path / "settings.json"
    store = SettingsStore(str(path))

    updated = store.update(
        selection=key,
        display={
            "font_family": "Verdana, Geneva, sans-serif",
            "x_axis_font_size": 18,
            "y_axis_font_size": 20,
        },
    )
    assert updated["display"][key]["font_family"] == "Verdana, Geneva, sans-serif"
    assert updated["display"][key]["x_axis_font_size"] == 18
    assert updated["display"][key]["y_axis_font_size"] == 20
    assert updated["multiview_display"][key]["font_family"] == "Arial, Helvetica, sans-serif"
    assert updated["multiview_display"][key]["x_axis_font_size"] == 11
    assert updated["multiview_display"][key]["y_axis_font_size"] == 11
    assert updated["multiview_display"][key]["axis_label_gap"] is None

    updated = store.update(
        selection=key,
        multiview_display={
            "font_family": "Tahoma, Verdana, sans-serif",
            "x_axis_font_size": 9,
            "y_axis_font_size": 14,
            "axis_label_gap": 7,
        },
    )
    assert updated["multiview_display"][key]["font_family"] == "Tahoma, Verdana, sans-serif"
    assert updated["multiview_display"][key]["x_axis_font_size"] == 9
    assert updated["multiview_display"][key]["y_axis_font_size"] == 14
    assert updated["multiview_display"][key]["axis_label_gap"] == 7
    assert updated["display"][key]["font_family"] == "Verdana, Geneva, sans-serif"
    assert updated["display"][key]["x_axis_font_size"] == 18
    assert updated["display"][key]["y_axis_font_size"] == 20

    reloaded = SettingsStore(str(path)).get()
    assert reloaded["display"][key]["x_axis_font_size"] == 18
    assert reloaded["multiview_display"][key]["x_axis_font_size"] == 9
    assert reloaded["multiview_display"][key]["axis_label_gap"] == 7
