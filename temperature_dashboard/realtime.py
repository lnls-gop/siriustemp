"""WebSocket client registry and batched EPICS update broadcaster."""

import json
import logging
import queue
import threading
import time
import uuid

LOG = logging.getLogger("temperature_dashboard.realtime")


class ClientSession:
    def __init__(self, client_id, max_queue=200):
        self.client_id = client_id
        self.queue = queue.Queue(maxsize=max_queue)
        self.selections = set()

    def push(self, payload):
        try:
            self.queue.put_nowait(payload)
            return
        except queue.Full:
            pass
        try:
            self.queue.get_nowait()
            self.queue.task_done()
        except queue.Empty:
            pass
        try:
            self.queue.put_nowait(payload)
        except queue.Full:
            pass


class ClientHub:
    def __init__(self):
        self._lock = threading.RLock()
        self._clients = {}

    def register(self):
        client = ClientSession(uuid.uuid4().hex)
        with self._lock:
            self._clients[client.client_id] = client
        LOG.info("WebSocket client connected: %s", client.client_id[:8])
        return client

    def unregister(self, client_id):
        with self._lock:
            self._clients.pop(client_id, None)
        LOG.info("WebSocket client disconnected: %s", client_id[:8])

    def set_subscriptions(self, client_id, selections):
        with self._lock:
            client = self._clients.get(client_id)
            if client is not None:
                client.selections = set(selections)

    def publish(self, selection, payload):
        with self._lock:
            clients = tuple(self._clients.values())
        for client in clients:
            if selection in client.selections:
                client.push(payload)


class UpdateBroker:
    """Batch rapid PyEpics callback notifications before browser delivery."""

    def __init__(self, monitor, hub, pv_to_selections, batch_period=0.12):
        self.monitor = monitor
        self.hub = hub
        self.pv_to_selections = {
            name: tuple(selections) if not isinstance(selections, str) else (selections,)
            for name, selections in pv_to_selections.items()
        }
        self.batch_period = max(float(batch_period), 0.03)
        self._lock = threading.Lock()
        self._changed = set()
        self._event = threading.Event()
        self._stop = threading.Event()
        self._thread = threading.Thread(
            target=self._run, name="temperature-update-broker", daemon=True
        )

    def start(self):
        self.monitor.add_listener(self.mark_changed)
        self._thread.start()

    def stop(self):
        self.monitor.remove_listener(self.mark_changed)
        self._stop.set()
        self._event.set()
        if self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def mark_changed(self, pvname):
        with self._lock:
            self._changed.add(pvname)
        self._event.set()

    def _drain(self):
        with self._lock:
            names = tuple(self._changed)
            self._changed.clear()
            self._event.clear()
        return names

    def _run(self):
        while not self._stop.is_set():
            self._event.wait(timeout=0.5)
            if self._stop.is_set():
                break
            # Small coalescing window: one browser update can contain many CA
            # callbacks without delaying operator-visible changes materially.
            time.sleep(self.batch_period)
            names = self._drain()
            if not names:
                continue
            states = self.monitor.state_for(names)
            grouped = {}
            for name, state in states.items():
                selections = self.pv_to_selections.get(name, ())
                for selection in selections:
                    grouped.setdefault(selection, []).append(state)
            for selection, samples in grouped.items():
                self.hub.publish(
                    selection,
                    json.dumps(
                        {
                            "type": "update",
                            "selection": selection,
                            "samples": samples,
                        },
                        separators=(",", ":"),
                    ),
                )
