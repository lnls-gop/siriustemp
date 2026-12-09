"""Persistent dashboard alarm, appearance and per-chart display settings."""

import json
import math
import os
import threading

from .pv_config import DEFAULT_LIMITS, PV_TREE, all_pvs, monitorable_keys

DEFAULT_APPEARANCE = {
    "font_family": "Arial, Helvetica, sans-serif",
    # Stored as point-size presets matching the familiar Microsoft Word list.
    # Legacy 0.85..1.45 multiplier values are migrated transparently.
    "font_scale": 11,
}

DEFAULT_DISPLAY = {
    # Per-selection chart typography. Font family and both axis sizes are local
    # to the graph so editing one subsystem never changes another graph.
    "font_family": "Arial, Helvetica, sans-serif",
    "x_axis_font_size": 11,
    "y_axis_font_size": 11,
    # Per-selection X-axis label composition. This is deliberately NOT global.
    "axis_pv_fields": ["first", "middle", "last"],
    # 1 = show every label, 2 = show every second category, etc.
    "axis_label_gap": 1,
    # Local per-graph switch for the numeric temperature readings drawn on bars.
    "show_bar_values": True,
    # Local alarm-audio policy. Sound selection lives in Settings per graph.
    "alarm_sound_enabled": True,
    "alarm_sound": "builtin:classic",
    "alarm_fallback": "classic",
    "alarm_gain": 1.0,
    # Optional operator-friendly X-axis aliases keyed by the real EPICS PV name.
    "pv_aliases": {},
}

DEFAULT_MULTIVIEW_DISPLAY = {
    # Typography and X-label cadence used only while this graph is rendered
    # inside MultiView. They are intentionally independent from DEFAULT_DISPLAY
    # so single-graph settings never leak into MultiView and vice-versa.
    "font_family": "Arial, Helvetica, sans-serif",
    "x_axis_font_size": 11,
    "y_axis_font_size": 11,
    # None means "use the runtime density default": gap 5 only when the graph
    # contains more than 40 PVs, otherwise gap 1. Once the operator edits it,
    # the explicit positive integer is persisted for this MultiView graph.
    "axis_label_gap": None,
}

ALARM_SOUND_PRESETS = ("classic", "low", "pulse", "dual")
DEFAULT_AUDIO = {"global_enabled": True}

# Global display/layout configuration. In automatic mode the browser chooses
# the effective profile from its current viewport. The remaining values are
# persisted so that switching to manual mode restores the operator's choice.
DEFAULT_LAYOUT = {
    "mode": "auto",
    "profile": "monitor_1920x1200",
    "ui_scale": 1.08,
    "max_columns": 2,
    "panel_min_width": 620,
    "chart_height": 480,
}

LAYOUT_PROFILES = {
    "full_hd_1920x1080": {
        "ui_scale": 1.00,
        "max_columns": 2,
        "panel_min_width": 560,
        "chart_height": 430,
    },
    "monitor_1920x1200": {
        "ui_scale": 1.08,
        "max_columns": 2,
        "panel_min_width": 620,
        "chart_height": 480,
    },
    "tv_uhd": {
        "ui_scale": 1.55,
        "max_columns": 3,
        "panel_min_width": 820,
        "chart_height": 720,
    },
}
LAYOUT_MODES = ("auto", "manual")
LAYOUT_PROFILE_NAMES = tuple(LAYOUT_PROFILES) + ("custom",)

WORD_FONT_SIZES = (8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72)
AXIS_PV_FIELDS = ("first", "middle", "last")

OPERATION_MODES = ("mode_1", "mode_2")
DEFAULT_OPERATION_MODE = "mode_1"

FONT_FAMILIES = (
    "Arial, Helvetica, sans-serif",
    "Helvetica, Arial, sans-serif",
    "'Segoe UI', Arial, sans-serif",
    "Verdana, Geneva, sans-serif",
    "Tahoma, Verdana, sans-serif",
    "'DejaVu Sans', Arial, sans-serif",
    "'Liberation Sans', Arial, sans-serif",
    "'DejaVu Sans Mono', Consolas, monospace",
)


def _number_or_none(value):
    if value in (None, ""):
        return None
    try:
        value = float(value)
    except (TypeError, ValueError):
        raise ValueError("alarm limits must be numbers or null")
    if not math.isfinite(value):
        raise ValueError("alarm limits must be finite")
    return value


def _operation_mode(value):
    return value if value in OPERATION_MODES else DEFAULT_OPERATION_MODE


def _selection_for_pv(pvname):
    for main, cfg in PV_TREE.items():
        if pvname in cfg.get("pvs", ()):
            return main
        for secondary, pvnames in cfg.get("secondary", {}).items():
            if pvname in pvnames:
                return "{}::{}".format(main, secondary)
    return None


def _setpoint_alarm_conflicts(setpoint, limits):
    """Return configured alarm thresholds that place SP outside the valid band."""
    if setpoint is None:
        return []
    conflicts = []
    for label, value in (("LOLO", limits.get("major_low")), ("LO", limits.get("minor_low"))):
        if value is not None and setpoint < value:
            conflicts.append((label, value))
    for label, value in (("HI", limits.get("minor_high")), ("HIHI", limits.get("major_high"))):
        if value is not None and setpoint > value:
            conflicts.append((label, value))
    return conflicts


def _setpoint_conflict_message(conflicts):
    details = ", ".join("{} {:.6g} °C".format(label, value) for label, value in conflicts)
    return (
        "Setpoint blocked: SP must be greater than or equal to configured LO/LOLO "
        "thresholds and lower than or equal to configured HI/HIHI thresholds. "
        "Conflict(s): {}".format(details)
    )


def validate_limits(raw, operation_mode=DEFAULT_OPERATION_MODE):
    raw = raw or {}
    mode = _operation_mode(operation_mode)
    limits = {key: _number_or_none(raw.get(key)) for key in DEFAULT_LIMITS}

    # Temperature axis bounds are always active and independent of the selected
    # operating mode. Alarm thresholds may sit exactly on Bot/Top.
    bottom = limits["bottom_limit"]
    top = limits["top_limit"]
    if bottom is not None and top is not None and not bottom < top:
        raise ValueError("Bot must be lower than Top")

    alarm_order = [
        ("LOLO", limits["major_low"]),
        ("LO", limits["minor_low"]),
        ("HI", limits["minor_high"]),
        ("HIHI", limits["major_high"]),
    ]
    present_alarms = [(label, value) for label, value in alarm_order if value is not None]

    thermal_min = limits["thermal_min"]
    thermal_max = limits["thermal_max"]
    setpoint = limits["setpoint"]

    # The mode-specific subsystems are exclusive. In THERMAL, validate the
    # active Colour Range. In ALARMS, stored TR values are preserved but ignored
    # and must never prevent the operator from enabling the alarm mode.
    if mode == "mode_2":
        if (thermal_min is None) != (thermal_max is None):
            raise ValueError("TR Min and TR Max must both be configured or both left empty")
        if thermal_min is not None:
            if setpoint is None:
                raise ValueError("Setpoint is required when Thermal Range is configured")
            if not thermal_min < setpoint < thermal_max:
                raise ValueError("Thermal Range must satisfy: Min < Setpoint < Max")

    # ALARMS mode activates threshold validation/classification. The Setpoint must
    # stay inside the configured alarm band; thresholds themselves are never
    # suppressed by SP. Equality at a configured threshold is allowed.
    if mode == "mode_1":
        for (left_label, left), (right_label, right) in zip(present_alarms, present_alarms[1:]):
            if not left < right:
                raise ValueError("{} must be lower than {}".format(left_label, right_label))
        for label, value in present_alarms:
            if bottom is not None and value < bottom:
                raise ValueError("{} must be greater than or equal to Bot".format(label))
            if top is not None and value > top:
                raise ValueError("{} must be lower than or equal to Top".format(label))
        conflicts = _setpoint_alarm_conflicts(setpoint, limits)
        if conflicts:
            raise ValueError(_setpoint_conflict_message(conflicts))

    # THERMAL mode preserves alarm values without validating/activating them.

    return limits


def validate_pv_thermal(raw, validate_range=True):
    """Validate a per-PV setpoint with an optional complete colour range."""
    raw = raw or {}
    values = {
        "setpoint": _number_or_none(raw.get("setpoint")),
        "thermal_min": _number_or_none(raw.get("thermal_min")),
        "thermal_max": _number_or_none(raw.get("thermal_max")),
    }
    if values["setpoint"] is None:
        raise ValueError("Per-PV Setpoint must be configured")
    if (values["thermal_min"] is None) != (values["thermal_max"] is None):
        raise ValueError("Per-PV TR Min and TR Max must both be configured or both left empty")
    if values["thermal_min"] is not None:
        if not values["thermal_min"] < values["setpoint"] < values["thermal_max"]:
            raise ValueError("Per-PV Thermal Range must satisfy: Min < Setpoint < Max")
    return values


def validate_pv_alarms(raw, axis_limits=None):
    """Validate a per-PV Setpoint and optional alarm thresholds."""
    raw = raw or {}
    values = {
        "setpoint": _number_or_none(raw.get("setpoint")),
        "major_high": _number_or_none(raw.get("major_high")),
        "minor_high": _number_or_none(raw.get("minor_high")),
        "minor_low": _number_or_none(raw.get("minor_low")),
        "major_low": _number_or_none(raw.get("major_low")),
    }
    if values["setpoint"] is None:
        raise ValueError("Per-PV Setpoint must be configured")

    alarm_order = [
        ("LOLO", values["major_low"]),
        ("LO", values["minor_low"]),
        ("HI", values["minor_high"]),
        ("HIHI", values["major_high"]),
    ]
    present = [(label, value) for label, value in alarm_order if value is not None]
    for (left_label, left), (right_label, right) in zip(present, present[1:]):
        if not left < right:
            raise ValueError("{} must be lower than {}".format(left_label, right_label))

    axis_limits = axis_limits or {}
    bottom = _number_or_none(axis_limits.get("bottom_limit"))
    top = _number_or_none(axis_limits.get("top_limit"))
    for label, value in present:
        if bottom is not None and value < bottom:
            raise ValueError("{} must be greater than or equal to Bot".format(label))
        if top is not None and value > top:
            raise ValueError("{} must be lower than or equal to Top".format(label))

    conflicts = _setpoint_alarm_conflicts(values["setpoint"], values)
    if conflicts:
        raise ValueError(_setpoint_conflict_message(conflicts))
    return values


def _word_size(value, default):
    try:
        size = float(value)
    except (TypeError, ValueError):
        size = float(default)
    if size <= 2.0:
        size *= 11.0
    return min(WORD_FONT_SIZES, key=lambda candidate: abs(candidate - size))


def validate_appearance(raw):
    raw = raw or {}
    family = raw.get("font_family", DEFAULT_APPEARANCE["font_family"])
    if family not in FONT_FAMILIES:
        family = DEFAULT_APPEARANCE["font_family"]
    return {
        "font_family": family,
        "font_scale": _word_size(raw.get("font_scale"), DEFAULT_APPEARANCE["font_scale"]),
    }


def _bounded_number(value, default, low, high, cast=float):
    try:
        value = cast(value)
    except (TypeError, ValueError):
        value = cast(default)
    return max(low, min(high, value))


def validate_layout(raw):
    raw = raw or {}
    mode = raw.get("mode", DEFAULT_LAYOUT["mode"])
    if mode not in LAYOUT_MODES:
        mode = DEFAULT_LAYOUT["mode"]

    profile = raw.get("profile", DEFAULT_LAYOUT["profile"])
    # A legacy internal build exposed a dedicated dual-monitor profile. The public release removes that
    # operator option; migrate an existing saved choice to Custom while
    # preserving its stored geometry values below.
    legacy_dual = profile == "dual_1920x1200"
    if legacy_dual:
        profile = "custom"
    elif profile not in LAYOUT_PROFILE_NAMES:
        profile = DEFAULT_LAYOUT["profile"]

    values = dict(DEFAULT_LAYOUT)
    values.update({"mode": mode, "profile": profile})

    # Named manual profiles are canonical presets. Custom keeps explicit
    # operator values. In automatic mode these persisted values are only a
    # fallback/manual preference; the browser selects the effective profile.
    if profile in LAYOUT_PROFILES:
        values.update(LAYOUT_PROFILES[profile])
    else:
        values.update({
            "ui_scale": _bounded_number(
                raw.get("ui_scale"), DEFAULT_LAYOUT["ui_scale"], 0.70, 2.00
            ),
            "max_columns": _bounded_number(
                raw.get("max_columns"), DEFAULT_LAYOUT["max_columns"], 1, 6, int
            ),
            "panel_min_width": _bounded_number(
                raw.get("panel_min_width"), DEFAULT_LAYOUT["panel_min_width"], 320, 1800, int
            ),
            "chart_height": _bounded_number(
                raw.get("chart_height"), DEFAULT_LAYOUT["chart_height"], 300, 1800, int
            ),
        })
    return values


def validate_display(raw, legacy_fields=None, legacy_axis_font_size=None, legacy_font_family=None):
    raw = raw or {}
    fallback_fields = legacy_fields or DEFAULT_DISPLAY["axis_pv_fields"]
    family = raw.get("font_family", legacy_font_family or DEFAULT_DISPLAY["font_family"])
    if family not in FONT_FAMILIES:
        family = legacy_font_family if legacy_font_family in FONT_FAMILIES else DEFAULT_DISPLAY["font_family"]
    fallback_axis_size = _word_size(
        legacy_axis_font_size,
        DEFAULT_DISPLAY["x_axis_font_size"],
    ) if legacy_axis_font_size is not None else DEFAULT_DISPLAY["x_axis_font_size"]
    x_axis_font_size = _word_size(raw.get("x_axis_font_size"), fallback_axis_size)
    y_axis_font_size = _word_size(raw.get("y_axis_font_size"), fallback_axis_size)
    requested_fields = raw.get("axis_pv_fields", fallback_fields)
    if not isinstance(requested_fields, (list, tuple)):
        requested_fields = fallback_fields
    axis_fields = []
    for item in requested_fields:
        if item in AXIS_PV_FIELDS and item not in axis_fields:
            axis_fields.append(item)
    if not axis_fields:
        axis_fields = list(DEFAULT_DISPLAY["axis_pv_fields"])

    try:
        gap = int(raw.get("axis_label_gap", DEFAULT_DISPLAY["axis_label_gap"]))
    except (TypeError, ValueError):
        gap = DEFAULT_DISPLAY["axis_label_gap"]
    gap = max(1, min(100, gap))

    show_bar_values = raw.get("show_bar_values", DEFAULT_DISPLAY["show_bar_values"])
    if isinstance(show_bar_values, str):
        show_bar_values = show_bar_values.strip().lower() not in ("0", "false", "no", "off", "")
    else:
        show_bar_values = bool(show_bar_values)

    alarm_sound_enabled = raw.get("alarm_sound_enabled", DEFAULT_DISPLAY["alarm_sound_enabled"])
    if isinstance(alarm_sound_enabled, str):
        alarm_sound_enabled = alarm_sound_enabled.strip().lower() not in ("0", "false", "no", "off", "")
    else:
        alarm_sound_enabled = bool(alarm_sound_enabled)

    alarm_sound = str(raw.get("alarm_sound", DEFAULT_DISPLAY["alarm_sound"]) or "").strip()
    # v1.6 stored bare built-in ids; migrate them transparently.
    if alarm_sound.lower() in ALARM_SOUND_PRESETS:
        alarm_sound = "builtin:" + alarm_sound.lower()
    elif alarm_sound.startswith("builtin:"):
        preset = alarm_sound.split(":", 1)[1].lower()
        alarm_sound = "builtin:" + preset if preset in ALARM_SOUND_PRESETS else DEFAULT_DISPLAY["alarm_sound"]
    elif alarm_sound.startswith("file:"):
        filename = os.path.basename(alarm_sound.split(":", 1)[1].strip())
        alarm_sound = "file:" + filename if filename else DEFAULT_DISPLAY["alarm_sound"]
    else:
        alarm_sound = DEFAULT_DISPLAY["alarm_sound"]

    fallback = str(raw.get("alarm_fallback", DEFAULT_DISPLAY["alarm_fallback"]) or "").strip().lower()
    if fallback not in ALARM_SOUND_PRESETS:
        fallback = DEFAULT_DISPLAY["alarm_fallback"]
    try:
        gain = float(raw.get("alarm_gain", DEFAULT_DISPLAY["alarm_gain"]))
    except (TypeError, ValueError):
        gain = DEFAULT_DISPLAY["alarm_gain"]
    gain = max(0.05, min(2.0, gain))

    aliases = {}
    raw_aliases = raw.get("pv_aliases") or {}
    if isinstance(raw_aliases, dict):
        known_pvs = set(all_pvs())
        for pvname, alias in raw_aliases.items():
            pvname = str(pvname or "").strip()
            alias = str(alias or "").strip()
            if pvname in known_pvs and alias:
                # Keep aliases concise enough for an axis label while preserving
                # the real EPICS PV name everywhere else in the application.
                aliases[pvname] = alias[:120]

    return {
        "font_family": family,
        "x_axis_font_size": x_axis_font_size,
        "y_axis_font_size": y_axis_font_size,
        "axis_pv_fields": axis_fields,
        "axis_label_gap": gap,
        "show_bar_values": show_bar_values,
        "alarm_sound_enabled": alarm_sound_enabled,
        "alarm_sound": alarm_sound,
        "alarm_fallback": fallback,
        "alarm_gain": gain,
        "pv_aliases": aliases,
    }


def validate_multiview_display(raw):
    raw = raw or {}
    family = raw.get("font_family", DEFAULT_MULTIVIEW_DISPLAY["font_family"])
    if family not in FONT_FAMILIES:
        family = DEFAULT_MULTIVIEW_DISPLAY["font_family"]
    raw_gap = raw.get("axis_label_gap", DEFAULT_MULTIVIEW_DISPLAY["axis_label_gap"])
    if raw_gap in (None, ""):
        gap = None
    else:
        try:
            gap = max(1, min(100, int(raw_gap)))
        except (TypeError, ValueError):
            gap = None
    return {
        "font_family": family,
        "x_axis_font_size": _word_size(
            raw.get("x_axis_font_size"), DEFAULT_MULTIVIEW_DISPLAY["x_axis_font_size"]
        ),
        "y_axis_font_size": _word_size(
            raw.get("y_axis_font_size"), DEFAULT_MULTIVIEW_DISPLAY["y_axis_font_size"]
        ),
        "axis_label_gap": gap,
    }


class SettingsStore:
    def __init__(self, path):
        self.path = os.path.abspath(path)
        self._lock = threading.RLock()
        self._data = self._defaults()
        self._load()

    @staticmethod
    def _defaults():
        return {
            "appearance": dict(DEFAULT_APPEARANCE),
            "layout": dict(DEFAULT_LAYOUT),
            "audio": dict(DEFAULT_AUDIO),
            "operation_modes": {key: DEFAULT_OPERATION_MODE for key in monitorable_keys()},
            "limits": {key: dict(DEFAULT_LIMITS) for key in monitorable_keys()},
            "display": {key: dict(DEFAULT_DISPLAY) for key in monitorable_keys()},
            "multiview_display": {key: dict(DEFAULT_MULTIVIEW_DISPLAY) for key in monitorable_keys()},
            "pv_thermal": {},
            "pv_alarms": {},
        }

    def _load(self):
        if not os.path.exists(self.path):
            return
        try:
            with open(self.path, "r", encoding="utf-8") as stream:
                raw = json.load(stream)

            raw_appearance = raw.get("appearance") or {}
            appearance = validate_appearance(raw_appearance)
            layout = validate_layout(raw.get("layout"))
            raw_audio = raw.get("audio") or {}
            global_enabled = raw_audio.get("global_enabled", DEFAULT_AUDIO["global_enabled"])
            if isinstance(global_enabled, str):
                global_enabled = global_enabled.strip().lower() not in ("0", "false", "no", "off", "")
            else:
                global_enabled = bool(global_enabled)
            audio = {"global_enabled": global_enabled}

            # A legacy internal build stored axis label fields globally under appearance. When
            # loading such a file, use that value as the initial per-chart
            # display setting. From this version onward each graph persists its
            # own selection independently.
            legacy_fields = raw_appearance.get("axis_pv_fields")
            if not isinstance(legacy_fields, (list, tuple)):
                legacy_fields = None

            raw_limits = raw.get("limits") or {}
            raw_pv_thermal = raw.get("pv_thermal") or {}
            raw_modes = raw.get("operation_modes") or {}
            legacy_global_mode = raw.get("operation_mode")

            # Operation mode belongs to each graph/selection, never to the
            # application globally. A v1.3.0 global mode is copied to each
            # graph. Older files without any mode default to ALARMS. Stored
            # Colour Range values alone never imply THERMAL mode; v1.3.3 keeps
            # inactive-mode values persisted but isolates them at runtime.
            operation_modes = {}
            for key in monitorable_keys():
                explicit = raw_modes.get(key) if isinstance(raw_modes, dict) else None
                if explicit in OPERATION_MODES:
                    operation_modes[key] = explicit
                    continue
                if legacy_global_mode in OPERATION_MODES:
                    operation_modes[key] = legacy_global_mode
                    continue
                operation_modes[key] = DEFAULT_OPERATION_MODE

            limits = {key: dict(DEFAULT_LIMITS) for key in monitorable_keys()}
            for key, values in raw_limits.items():
                if key in limits:
                    mode = operation_modes[key]
                    try:
                        limits[key] = validate_limits(values, mode)
                    except ValueError as exc:
                        # Older files could contain an SP outside the corrected
                        # active alarm band. During migration from a file with no
                        # explicit mode, preserve thresholds and clear only that SP.
                        no_explicit_mode = legacy_global_mode not in OPERATION_MODES and not (isinstance(raw_modes, dict) and raw_modes.get(key) in OPERATION_MODES)
                        if no_explicit_mode and mode == "mode_1" and str(exc).startswith("Setpoint blocked:"):
                            migrated = dict(values or {})
                            migrated["setpoint"] = None
                            limits[key] = validate_limits(migrated, mode)
                        else:
                            raise

            display = {
                key: validate_display(
                    {},
                    legacy_fields=legacy_fields,
                    legacy_axis_font_size=appearance.get("font_scale"),
                    legacy_font_family=appearance.get("font_family"),
                )
                for key in monitorable_keys()
            }
            for key, values in (raw.get("display") or {}).items():
                if key in display:
                    display[key] = validate_display(
                        values,
                        legacy_fields=legacy_fields,
                        legacy_axis_font_size=appearance.get("font_scale"),
                        legacy_font_family=appearance.get("font_family"),
                    )

            # MultiView typography starts from its own neutral defaults. Do not
            # seed it from single-graph display settings: that separation is an
            # explicit operator requirement from v1.10.7 onward.
            multiview_display = {
                key: dict(DEFAULT_MULTIVIEW_DISPLAY) for key in monitorable_keys()
            }
            for key, values in (raw.get("multiview_display") or {}).items():
                if key in multiview_display:
                    multiview_display[key] = validate_multiview_display(values)

            known_pvs = set(all_pvs())
            pv_thermal = {}
            for pvname, values in (raw.get("pv_thermal") or {}).items():
                if pvname in known_pvs:
                    try:
                        pv_thermal[pvname] = validate_pv_thermal(values)
                    except ValueError:
                        # Ignore one malformed override without discarding the
                        # rest of the operator's settings file.
                        continue

            pv_alarms = {}
            for pvname, values in (raw.get("pv_alarms") or {}).items():
                if pvname in known_pvs:
                    try:
                        # One physical PV may intentionally appear in more than one graph.
                        # Stored values are graph-agnostic; graph axis compatibility is
                        # validated when the operator edits/applies the override.
                        pv_alarms[pvname] = validate_pv_alarms(values, None)
                    except ValueError:
                        continue

            self._data = {
                "appearance": appearance,
                "layout": layout,
                "audio": audio,
                "operation_modes": operation_modes,
                "limits": limits,
                "display": display,
                "multiview_display": multiview_display,
                "pv_thermal": pv_thermal,
                "pv_alarms": pv_alarms,
            }
        except Exception:
            # Invalid/corrupt settings must never prevent the monitoring app
            # from starting. Keep defaults; the next successful save repairs it.
            self._data = self._defaults()

    def get(self):
        with self._lock:
            return json.loads(json.dumps(self._data))

    def update(
        self, selection=None, limits=None, appearance=None, display=None, multiview_display=None, layout=None, operation_mode=None, audio=None,
        pvname=None, pv_thermal=None, clear_pv_thermal=False,
        pv_alarms=None, clear_pv_alarms=False,
    ):
        with self._lock:
            updated = self.get()
            updated.setdefault("operation_modes", {key: DEFAULT_OPERATION_MODE for key in monitorable_keys()})
            updated.setdefault(
                "multiview_display",
                {key: dict(DEFAULT_MULTIVIEW_DISPLAY) for key in monitorable_keys()},
            )

            if operation_mode is not None and selection is None:
                raise ValueError("selection is required for per-chart operation mode")

            next_mode = DEFAULT_OPERATION_MODE
            if selection is not None:
                if selection not in updated["limits"]:
                    raise ValueError("unknown selection: {}".format(selection))
                next_mode = _operation_mode(
                    operation_mode if operation_mode is not None
                    else updated["operation_modes"].get(selection)
                )

                # A mode change validates only the selected graph. Other charts
                # keep their own independent modes and active rule sets.
                if operation_mode is not None:
                    candidate = limits if limits is not None else updated["limits"][selection]
                    try:
                        validate_limits(candidate, next_mode)
                    except ValueError as exc:
                        label = "ALARMS" if next_mode == "mode_1" else "THERMAL"
                        raise ValueError("Cannot enable {} for {}: {}".format(label, selection, exc))
                    updated["operation_modes"][selection] = next_mode

                if limits is not None:
                    updated["limits"][selection] = validate_limits(limits, next_mode)
                if display is not None:
                    merged_display = dict(updated["display"].get(selection) or DEFAULT_DISPLAY)
                    merged_display.update(display)
                    updated["display"][selection] = validate_display(merged_display)
                if multiview_display is not None:
                    merged_multiview = dict(
                        updated["multiview_display"].get(selection) or DEFAULT_MULTIVIEW_DISPLAY
                    )
                    merged_multiview.update(multiview_display)
                    updated["multiview_display"][selection] = validate_multiview_display(merged_multiview)
            elif display is not None or multiview_display is not None:
                raise ValueError("selection is required for per-chart display settings")

            if appearance is not None:
                updated["appearance"] = validate_appearance(appearance)
            if layout is not None:
                updated["layout"] = validate_layout(layout)
            if audio is not None:
                current_audio = dict(updated.get("audio") or DEFAULT_AUDIO)
                if "global_enabled" in audio:
                    value = audio.get("global_enabled")
                    if isinstance(value, str):
                        value = value.strip().lower() not in ("0", "false", "no", "off", "")
                    current_audio["global_enabled"] = bool(value)
                updated["audio"] = current_audio

            if pv_thermal is not None or clear_pv_thermal or pv_alarms is not None or clear_pv_alarms:
                known_pvs = set(all_pvs())
                if not pvname or pvname not in known_pvs:
                    raise ValueError("unknown PV: {}".format(pvname or "<empty>"))
                pv_selection = selection if selection in updated["limits"] else _selection_for_pv(pvname)
                if not pv_selection or pv_selection not in updated["limits"]:
                    raise ValueError("unable to resolve graph selection for individual PV reference")
                pv_mode = _operation_mode(updated["operation_modes"].get(pv_selection))

                if clear_pv_thermal:
                    updated.setdefault("pv_thermal", {}).pop(pvname, None)
                if clear_pv_alarms:
                    updated.setdefault("pv_alarms", {}).pop(pvname, None)

                if pv_thermal is not None:
                    if pv_mode != "mode_2":
                        raise ValueError("Individual Thermal Colour can only be edited while the graph is in THERMAL mode")
                    updated.setdefault("pv_thermal", {})[pvname] = validate_pv_thermal(pv_thermal)

                if pv_alarms is not None:
                    if pv_mode != "mode_1":
                        raise ValueError("Individual Alarm Reference can only be edited while the graph is in ALARMS mode")
                    validated_pv = validate_pv_alarms(pv_alarms, updated["limits"][pv_selection])
                    updated.setdefault("pv_alarms", {})[pvname] = validated_pv

            self._data = updated
            self._save_locked()
            return self.get()

    def _save_locked(self):
        directory = os.path.dirname(self.path)
        if directory:
            os.makedirs(directory, exist_ok=True)
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as stream:
            json.dump(self._data, stream, indent=2, sort_keys=True)
            stream.write("\n")
        os.replace(tmp, self.path)
