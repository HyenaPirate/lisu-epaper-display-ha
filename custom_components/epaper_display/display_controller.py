"""Display runtime and action dispatch, independent of dashboard logic."""
import asyncio
from uuid import uuid4
from copy import deepcopy
from datetime import datetime, timezone
import logging
from homeassistant.core import callback
from homeassistant.exceptions import HomeAssistantError
from .const import CONF_TOPIC_ROOT, EVENT_ACTION_RESULT, EVENT_DEVICE
from .mqtt_manager import MQTTManager
from .dashboard import DashboardSession
from .management import PanelClient
from .media import Media, references
from .protocol import decode, encode_action

_LOGGER = logging.getLogger(__name__)


class DisplayController:
    def __init__(self, hass, entry):
        self.hass = hass
        self.entry_id = entry.entry_id
        self.name = entry.title
        self.root = entry.data[CONF_TOPIC_ROOT]
        self.mqtt = MQTTManager(hass, self.root, self._receive)
        self.dashboard = DashboardSession(hass, entry, self.mqtt)
        self.management = PanelClient(self)
        self.media = Media(self)
        self.dashboard.media = self.media
        self.availability = "unknown"
        self.states = {}
        self._listeners = set()
        self._pending = {}
        self.actions = None
        self.last_result = None
        self.last_message_at = None

    async def async_start(self):
        await self.dashboard.async_start()
        try:
            await self.mqtt.async_start()
        except BaseException:
            self.dashboard.async_stop()
            raise
        _LOGGER.info("Listening to display %s at %s", self.name, self.root)

    @callback
    def async_stop(self):
        self._fail_pending()
        self._listeners.clear()
        self.dashboard.async_stop()
        self.media.stop()
        self.management.stop()
        self.mqtt.async_stop()
        self.availability = "unknown"
        self.states.clear()
        self.actions = self.last_result = None
        self.last_message_at = None

    @callback
    def _receive(self, topic, payload, retained):
        self.last_message_at = datetime.now(timezone.utc).isoformat()
        if topic == "panel/reply":
            if not retained:
                self.management.receive(payload)
            return
        data = decode(payload)
        _LOGGER.debug("Display %s received %s (retained=%s)", self.root, topic, retained)
        if topic == "availability":
            self.availability = data if data in ("online", "offline") else "unknown"
            if self.availability == "online":
                self.media.schedule()
            if self.availability == "offline":
                self.dashboard.end()
                self.last_result = None
                self._fail_pending()
            self._notify(None)
        elif topic.startswith("state/"):
            name = topic.removeprefix("state/")
            # Retained snapshots can arrive before availability. Cache last seen
            # values even when offline; availability qualifies their freshness.
            if payload in ("", b""):
                self.states.pop(name, None)
            else:
                self.states[name] = data
            if not retained and (
                (name == "mode_requested_name" and data != "Dashboard")
                or (name in ("mqtt_connected", "ha_connected") and data is not True)
            ):
                self.dashboard.end()
            self._notify(name)
        elif topic == "action/available":
            self.actions = data if isinstance(data, list) else None
        elif topic == "dashboard/ready" and not retained:
            self.dashboard.ready(data)
        elif topic == "action/result" and not retained:
            self.last_result = data
            if isinstance(data, dict) and isinstance(data.get("request_id"), str):
                pending = self._pending.get(data["request_id"])
                if pending and data.get("name") == pending[0] and not pending[1].done():
                    pending[1].set_result(data)
            self._fire(EVENT_ACTION_RESULT, "action/result", data)
        elif topic.startswith("event/") and not retained:
            name = topic.removeprefix("event/")
            if name in ("mode_stopped", "mode_failed") and data == "Dashboard":
                self.dashboard.end()
            self._fire(EVENT_DEVICE, name, data)

    @callback
    def subscribe(self, listener):
        self._listeners.add(listener)
        return lambda: self._listeners.discard(listener)

    @callback
    def _notify(self, key):
        for listener in tuple(self._listeners):
            try:
                listener(key)
            except Exception:
                _LOGGER.exception("Entity update failed for %s on %s", key, self.root)

    @callback
    def _fail_pending(self):
        for _, future in self._pending.values():
            if not future.done():
                future.set_result({"error": "Display disconnected"})

    async def command(self, name, **arguments):
        """Check command acceptance independently from reported entity state."""
        if self.availability != "online":
            raise HomeAssistantError(f"{self.name} is unavailable")
        rid = uuid4().hex
        future = asyncio.get_running_loop().create_future()
        self._pending[rid] = (name, future)
        try:
            async with asyncio.timeout(10):
                await self.async_send_action(name, arguments, rid)
                reply = await future
        except TimeoutError as err:
            raise HomeAssistantError(f"{self.name} did not confirm {name}") from err
        finally:
            self._pending.pop(rid, None)
        if reply.get("success") is not True or reply.get("result") is False:
            raise HomeAssistantError(reply.get("error") or f"{self.name} rejected {name}")

    @callback
    def _fire(self, event_type, name, data):
        self.hass.bus.async_fire(event_type, {
            "entry_id": self.entry_id, "topic_root": self.root,
            "name": name, "data": data,
        })

    async def async_send_action(self, name, arguments, request_id=None):
        if self.availability == "offline":
            raise HomeAssistantError(f"Display {self.name} reports offline")
        try:
            payload = encode_action(name, arguments, request_id)
        except (ValueError, TypeError) as err:
            raise HomeAssistantError(f"Invalid action payload: {err}") from err
        await self.media.ensure(references({"name": name, "args": arguments}))
        await self.mqtt.async_publish("action/set", payload)
        # Sending is not an execution acknowledgement; results arrive separately.

    @callback
    def snapshot(self):
        return deepcopy({
            "entry_id": self.entry_id, "name": self.name, "topic_root": self.root,
            "availability": self.availability, "states": self.states,
            "available_actions": self.actions, "last_action_result": self.last_result,
            "last_message_at": self.last_message_at, "dashboard": self.dashboard.snapshot(),
        })
