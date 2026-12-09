"""Real-time EPICS Channel Access monitor for Sirius temperature PVs.

The monitor owns persistent PyEpics ``PV`` objects and stores the latest scalar
state in memory. PVs are created lazily, in a CA-aware worker thread, when a
browser subscribes to a subsystem. PyEpics callbacks never perform network
reads; they only copy received values into the in-memory state and notify very
small listener callbacks.
"""

import logging
import math
import os
from decimal import Decimal, InvalidOperation, ROUND_DOWN
import queue
import threading
import time

try:
    import epics
except ModuleNotFoundError:  # allows simulation/UI development without PyEpics
    epics = None

LOG = logging.getLogger("temperature_dashboard.epics")


KELVIN_PVS = frozenset([
    "SI-03SP:RF-CryoMod-1:BT110_HeVesselHeaterTemp-Mon",
    "SI-03SP:RF-CryoMod-1:BT111_CavBotTemp-Mon",
    "SI-03SP:RF-CryoMod-1:BT112_CavTopTemp-Mon",
    "SI-03SP:RF-CryoMod-1:BT113_WaveguideCavTemp-Mon",
    "SI-03SP:RF-CryoMod-1:BT114_WaveguideCavTemp-Mon",
    "SI-03SP:RF-CryoMod-1:BT131_WaveguideHexTemp-Mon",
    "SI-03SP:RF-CryoMod-1:BT132_WaveguideHexTemp-Mon",
    "SI-03SP:RF-CryoMod-1:BT171_InLN2Temp-Mon",
    "SI-03SP:RF-CryoMod-1:BT172_WaveguideElbowTemp-Mon",
    "SI-03SP:RF-CryoMod-1:BT173_WaveguideElbowTemp-Mon",
    "SI-03SP:RF-CryoMod-1:BT174_OutLN2Temp-Mon",
    "SI-03SP:RF-CryoMod-1:BT181_FBTCavTemp-Mon",
    "SI-03SP:RF-CryoMod-1:BT182_FBTCavTemp-Mon",
    "SI-03SP:RF-CryoMod-1:BT183_RBTCavTemp-Mon",
    "SI-03SP:RF-CryoMod-1:BT184_RBTCavTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT210_HeVesselHeaterTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT211_CavBotTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT212_CavTopTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT213_WaveguideCavTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT214_WaveguideCavTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT231_WaveguideHexTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT232_WaveguideHexTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT271_InLN2Temp-Mon",
    "SI-03SP:RF-CryoMod-2:BT272_WaveguideElbowTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT273_WaveguideElbowTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT274_OutLN2Temp-Mon",
    "SI-03SP:RF-CryoMod-2:BT281_FBTCavTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT282_FBTCavTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT283_RBTCavTemp-Mon",
    "SI-03SP:RF-CryoMod-2:BT284_RBTCavTemp-Mon",
])
KELVIN_OFFSET = Decimal("273.15")


def _plain_scalar(value):
    if value is None:
        return None
    item = getattr(value, "item", None)
    if callable(item):
        try:
            return item()
        except (ValueError, TypeError):
            pass
    return value


def _temperature_to_celsius(pvname, value):
    """Return selected Kelvin PVs converted to degrees Celsius."""
    value = _plain_scalar(value)
    if value is None or pvname not in KELVIN_PVS:
        return value
    try:
        kelvin = Decimal(str(value))
        if not kelvin.is_finite():
            return value
        return float(kelvin - KELVIN_OFFSET)
    except (InvalidOperation, ValueError, TypeError):
        LOG.warning("Could not convert Kelvin PV %s value=%r to Celsius", pvname, value)
        return value


def _temperature_text(value):
    """Return a two-decimal temperature string truncated toward zero.

    The raw EPICS value is retained separately for alarm comparisons. Decimal is
    built from ``str(value)`` so presentation does not inherit binary float
    artefacts before truncation.
    """
    value = _plain_scalar(value)
    if value is None:
        return None
    try:
        decimal_value = Decimal(str(value))
        if not decimal_value.is_finite():
            return None
        truncated = decimal_value.quantize(Decimal("0.00"), rounding=ROUND_DOWN)
        if truncated == 0:
            truncated = Decimal("0.00")
        return format(truncated, ".2f")
    except (InvalidOperation, ValueError, TypeError):
        return None


class PVMonitor:
    """Own PyEpics PV objects and expose thread-safe current values."""

    def __init__(self, pvnames, simulation=False, simulation_period=0.5):
        self._pvnames = tuple(pvnames)
        self._pvset = set(self._pvnames)
        self._simulation = bool(simulation)
        self._simulation_period = max(float(simulation_period), 0.1)
        self._lock = threading.RLock()
        self._pvs = {}
        self._started = False
        self._queue = queue.Queue()
        self._queued = set()
        self._worker = None
        self._sim_worker = None
        self._sim_active = set()
        self._listeners = []
        self._stop_event = threading.Event()
        self._state = {
            name: {
                "pvname": name,
                "value": None,
                "value_text": None,
                "timestamp": None,
                "status": None,
                "severity": None,
                "connected": False,
                "error": None,
            }
            for name in self._pvnames
        }

    @property
    def simulation(self):
        return self._simulation

    @property
    def pyepics_available(self):
        return epics is not None

    @property
    def backend_label(self):
        if self._simulation:
            return "SIMULATION"
        if epics is None:
            return "PYEPICS UNAVAILABLE"
        return "EPICS CA"

    def add_listener(self, callback):
        """Register a small callback invoked as ``callback(pvname)`` on change."""
        with self._lock:
            if callback not in self._listeners:
                self._listeners.append(callback)

    def remove_listener(self, callback):
        with self._lock:
            if callback in self._listeners:
                self._listeners.remove(callback)

    def _notify(self, pvname):
        with self._lock:
            listeners = tuple(self._listeners)
        for callback in listeners:
            try:
                callback(pvname)
            except Exception:
                LOG.exception("PV listener failed for %s", pvname)

    def start(self):
        """Initialize the CA context and start the owning worker."""
        if self._started:
            return
        self._started = True
        self._stop_event.clear()

        if self._simulation:
            self._sim_worker = threading.Thread(
                target=self._simulation_worker,
                name="temperature-simulation-worker",
                daemon=True,
            )
            self._sim_worker.start()
            LOG.info("Temperature monitor started in SIMULATION mode")
            return

        if epics is None:
            with self._lock:
                for name in self._pvnames:
                    self._state[name]["error"] = "PyEpics is not installed."
            LOG.error("PyEpics is not installed")
            return

        # The initial Channel Access context is created in the application
        # thread. The CAThread below attaches to that initial context.
        epics.ca.initialize_libca()
        epics.ca.use_initial_context()
        LOG.info(
            "EPICS CA initialized (PREEMPTIVE_CALLBACK=%s, libca=%s)",
            getattr(epics.ca, "PREEMPTIVE_CALLBACK", None),
            epics.ca.find_libca(),
        )
        self._worker = epics.ca.CAThread(
            target=self._ca_worker,
            name="temperature-ca-worker",
            daemon=True,
        )
        self._worker.start()

    def ensure_pvs(self, pvnames):
        """Queue requested PVs for persistent monitoring."""
        names = tuple(name for name in pvnames if name in self._pvset)
        if not names:
            return
        if not self._started:
            self.start()

        if self._simulation:
            with self._lock:
                self._sim_active.update(names)
            # Populate immediately; the simulation worker will keep updating.
            for name in names:
                self._update_simulation_name(name, notify=True)
            return

        if epics is None:
            return

        with self._lock:
            for pvname in names:
                if pvname in self._pvs or pvname in self._queued:
                    continue
                self._queued.add(pvname)
                self._queue.put(pvname)

    def _ca_worker(self):
        epics.ca.use_initial_context()
        while not self._stop_event.is_set():
            pvname = None
            try:
                pvname = self._queue.get(timeout=0.05)
            except queue.Empty:
                pass

            if pvname is not None:
                try:
                    pv = epics.get_pv(
                        pvname,
                        form="time",
                        auto_monitor=True,
                        connection_callback=self._on_connection,
                    )
                    pv.add_callback(self._on_value, with_ctrlvars=False)
                    with self._lock:
                        self._pvs[pvname] = pv
                        self._state[pvname]["connected"] = bool(pv.connected)
                        if pv.connected:
                            self._state[pvname]["error"] = None
                    LOG.debug("PV created: %s connected=%s", pvname, pv.connected)
                except Exception as exc:
                    LOG.exception("Failed to create PV %s", pvname)
                    with self._lock:
                        self._state[pvname]["error"] = "{}: {}".format(
                            type(exc).__name__, exc
                        )
                    self._notify(pvname)
                finally:
                    with self._lock:
                        self._queued.discard(pvname)
                    self._queue.task_done()

            try:
                # Cheap in preemptive-callback mode and useful on installations
                # that still benefit from periodic CA event servicing.
                epics.poll(evt=1.0e-4, iot=0.02)
            except Exception:
                LOG.exception("EPICS poll failed")

    def _on_connection(self, pvname=None, conn=None, **_kwargs):
        if pvname is None:
            return
        with self._lock:
            state = self._state.get(pvname)
            if state is None:
                return
            state["connected"] = bool(conn)
            if conn:
                state["error"] = None
            else:
                state["value"] = None
                state["value_text"] = None
        LOG.debug("PV connection: %s -> %s", pvname, conn)
        self._notify(pvname)

    def _on_value(
        self,
        pvname=None,
        value=None,
        timestamp=None,
        status=None,
        severity=None,
        **_kwargs
    ):
        if pvname is None:
            return
        with self._lock:
            state = self._state.get(pvname)
            if state is None:
                return
            plain_value = _plain_scalar(value)
            temperature_value = _temperature_to_celsius(pvname, plain_value)
            state.update(
                value=temperature_value,
                value_text=_temperature_text(temperature_value),
                timestamp=_plain_scalar(timestamp),
                status=_plain_scalar(status),
                severity=_plain_scalar(severity),
                connected=True,
                error=None,
            )
        self._notify(pvname)

    def snapshot(self, pvnames=None):
        """Return a non-blocking copy of current states for requested PVs."""
        names = self._pvnames if pvnames is None else tuple(pvnames)
        self.ensure_pvs(names)
        with self._lock:
            return {name: dict(self._state[name]) for name in names if name in self._state}

    def state_for(self, pvnames):
        """Return states without triggering PV creation (used by broadcaster)."""
        names = tuple(pvnames)
        with self._lock:
            return {name: dict(self._state[name]) for name in names if name in self._state}

    def _update_simulation_name(self, name, notify=False):
        now = time.time()
        seed = sum(ord(ch) for ch in name)
        base = 20.0 + (seed % 2200) / 100.0
        # A small subset goes negative so LOW/LOLO UI can be tested.
        if seed % 47 == 0:
            base = -8.0 - (seed % 600) / 100.0
        wave = 2.2 * math.sin(now / 19.0 + (seed % 17))
        value = base + wave
        severity = 2 if seed % 53 == 0 else (1 if seed % 29 == 0 else 0)
        with self._lock:
            self._state[name].update(
                value=value,
                value_text=_temperature_text(value),
                timestamp=now,
                status=0,
                severity=severity,
                connected=True,
                error=None,
            )
        if notify:
            self._notify(name)

    def _simulation_worker(self):
        while not self._stop_event.wait(self._simulation_period):
            with self._lock:
                names = tuple(self._sim_active)
            for name in names:
                self._update_simulation_name(name, notify=True)

    def stop(self):
        self._stop_event.set()
        for worker in (self._worker, self._sim_worker):
            if worker is not None and worker.is_alive():
                worker.join(timeout=2.0)
        self._worker = None
        self._sim_worker = None

        with self._lock:
            pvs = tuple(self._pvs.values())
            self._pvs.clear()
            self._queued.clear()
            self._sim_active.clear()

        for pv in pvs:
            try:
                pv.disconnect()
            except Exception:
                pass
        self._started = False


def simulation_from_env():
    return os.getenv("TEMP_DASH_SIMULATION", "0").strip().lower() in {
        "1", "true", "yes", "on"
    }
