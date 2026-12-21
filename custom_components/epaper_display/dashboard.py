"""Session-scoped dashboard transport; independent of general device actions."""
import asyncio
import json
import logging
import math
import re
from homeassistant.core import callback
from homeassistant.helpers.event import async_track_state_change_event
from homeassistant.helpers.storage import Store
from .const import DOMAIN
from .graph_history import GraphHistory
from .layout import default_layout, for_pi, validate

_LOGGER = logging.getLogger(__name__)


def normalize_state(state):
    if state is None or state.state in ("unknown", "unavailable"):
        return {"available": False, "value": None, "unit": ""}
    value = state.state
    # Preserve textual states, including on/off. Only finite numbers are JSON numbers.
    try:
        number = float(value)
        if math.isfinite(number):
            value = int(value) if re.fullmatch(r"-?(0|[1-9][0-9]*)", value) else number
    except (ValueError, TypeError, OverflowError):
        pass
    unit = state.attributes.get("unit_of_measurement")
    return {"available": True, "value": value,
            "unit": unit if isinstance(unit, str) else ""}


class DashboardSession:
    def __init__(self, hass, entry, mqtt):
        self.hass = hass
        self.mqtt = mqtt
        self.store = Store(hass, 1, f"{DOMAIN}.dashboard.{entry.entry_id}")
        self.graphs = GraphHistory(hass, entry, self._graph_changed)
        self.layout = default_layout()
        self.bindings = []
        self.session_id = None
        self._active = False
        self._task = None
        self._unsubscribe = None
        self._wake = asyncio.Event()
        self._full = None
        self._save_lock = asyncio.Lock()
        self.last_sent = None
        self.last_error = None

    async def async_start(self):
        saved = await self.store.async_load()
        if saved is None:
            layout = default_layout()
        elif isinstance(saved, dict) and "entity_id" in saved and "blocks" not in saved:
            layout = self._single(saved["entity_id"], saved.get("title"), saved.get("immediate", False))
        else:
            layout = saved
        self.layout = validate(layout)
        await self.graphs.start(self.layout)
        self._active = True

    @callback
    def _graph_changed(self):
        if self._active and self.session_id:
            self._wake.set()

    @callback
    def async_stop(self):
        self._active = False
        self.graphs.stop()
        self.end()

    @callback
    def end(self):
        self.session_id = None
        if self._unsubscribe is not None:
            self._unsubscribe()
            self._unsubscribe = None
        if self._task is not None:
            self._task.cancel()
            self._task = None
        self._wake = asyncio.Event()
        self._full = None
        self.last_sent = None

    @callback
    def _watch(self):
        if self._unsubscribe is not None:
            self._unsubscribe()
            self._unsubscribe = None
        self.bindings = [b for b in self.layout["blocks"] if "entity_id" in b]
        ids = sorted({b["entity_id"] for b in self.bindings if b["type"] != "graph"})
        if ids and self.session_id:
            self._unsubscribe = async_track_state_change_event(self.hass, ids, self._changed)

    @callback
    def _changed(self, event):
        if self._active and self.session_id:
            self._wake.set()

    @callback
    def ready(self, payload):
        if not self._active or not isinstance(payload, dict):
            return
        session = payload.get("session_id")
        if not isinstance(session, str) or not re.fullmatch(r"[a-f0-9]{32}", session):
            return
        if session != self.session_id:
            self.end()
            self.session_id = session
            self._watch()
            self._task = self.hass.async_create_background_task(
                self._run(session, self._wake), f"epaper dashboard {session}")
        self._full = "init"
        self._wake.set()
        _LOGGER.info("Dashboard ready: %s", session)

    def _single(self, entity_id, title, immediate):
        state = self.hass.states.get(entity_id) if entity_id else None
        return default_layout(entity_id, title or (state.name if state else None), immediate)

    async def async_set_entity(self, entity_id, title, immediate):
        if not entity_id:
            raise ValueError("An entity is required")
        await self.save(self._single(entity_id, title, immediate), single=True)

    async def save(self, layout, *, single=False):
        candidate = validate(layout)
        async with self._save_lock:
            if not self._active:
                raise RuntimeError("Display unloaded")
            if single and not self._standard():
                raise ValueError("Custom layout active. Use set_dashboard or reset_dashboard first.")
            from .media_store import references
            await self.media.ensure(references(candidate))
            await self.store.async_save(candidate)
            self.layout = candidate
            if self._active:
                self.graphs.configure(candidate)
            if self._active and self.session_id:
                self._watch()
                if self._full != "init":
                    self._full = "config/set"
                self._wake.set()

    def _standard(self):
        blocks = self.layout["blocks"]
        if len(blocks) != 3:
            return False
        b = blocks[1]
        return self.layout == default_layout(b.get("entity_id"), b.get("config", {}).get("title"),
                                             b.get("immediate", False))

    def _values(self, bindings=None):
        values = {}
        for block in (self.bindings if bindings is None else bindings):
            if block["type"] == "graph":
                values[block["id"]] = self.graphs.payload(block)
                continue
            state = self.hass.states.get(block["entity_id"])
            value = normalize_state(state)
            if block["type"] == "text":
                value = {"text": state.state if value["available"] else None}
            elif value["available"]:
                value["unit"] = block.get("config", {}).get("unit", value["unit"])[:64]
            values[block["id"]] = value
        return values

    async def _run(self, session, wake):
        previous = {}
        while self._active and wake is self._wake:
            await wake.wait()
            wake.clear()
            full = self._full
            self._full = None
            try:
                current = self._values()
                changed = {k: v for k, v in current.items() if previous.get(k) != v}
                immediate = any(b.get("immediate", False) and b["id"] in changed
                                for b in self.bindings)
                if not full and not changed:
                    continue
                if not full and not immediate:
                    # An urgent update or layout edit can interrupt the short batch window.
                    try:
                        async with asyncio.timeout(0.25):
                            await wake.wait()
                    except TimeoutError:
                        pass
                    if self._full:
                        continue
                    wake.clear()
                    current = self._values()
                    changed = {k: v for k, v in current.items() if previous.get(k) != v}
                    if not changed:
                        continue
                    immediate = any(b.get("immediate", False) and b["id"] in changed
                                    for b in self.bindings)
                payload = {"session_id": session, "data": current if full else changed}
                if full:
                    payload["config"] = for_pi(self.layout)
                else:
                    payload["immediate"] = immediate
                suffix = "dashboard/" + (full or "data/set")
                encoded = json.dumps(payload, allow_nan=False, ensure_ascii=False)
                if len(encoded.encode()) > 131072:
                    raise ValueError("Dashboard message exceeds Pi limit of 128 KiB")
                await self.mqtt.async_publish(suffix, encoded, qos=1)
            except Exception as err:
                if wake is not self._wake:
                    return
                self.last_error = str(err)
                _LOGGER.warning("Dashboard publish failed: %s", err)
                if full == "init" or not self._full:
                    self._full = full
                wake.set()
                await asyncio.sleep(2)
                continue
            if wake is not self._wake:
                return
            previous = current
            self.last_sent = suffix
            self.last_error = None

    @callback
    def snapshot(self):
        return {"session_id": self.session_id, "layout": self.layout,
                "last_published_topic": self.last_sent, "last_error": self.last_error}
