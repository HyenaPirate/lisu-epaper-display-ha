"""Per-display transport over Home Assistant's existing MQTT client."""
from collections.abc import Callable
import logging
from homeassistant.components import mqtt
from homeassistant.core import HomeAssistant, callback

_LOGGER = logging.getLogger(__name__)


class MQTTManager:
    def __init__(self, hass: HomeAssistant, root: str, handler: Callable):
        self.hass = hass
        self.root = root
        self._handler = handler
        self._unsubscribe = []
        self._active = False

    async def async_start(self):
        if self._active:
            return
        self._active = True
        try:
            for suffix in ("availability", "state/+", "event/+", "action/available", "action/result", "dashboard/ready", "panel/reply"):
                unsubscribe = await mqtt.async_subscribe(
                    self.hass, f"{self.root}/{suffix}", self._receive, qos=1
                )
                self._unsubscribe.append(unsubscribe)
        except BaseException:
            self.async_stop()
            raise

    @callback
    def _receive(self, message):
        if not self._active:
            return
        suffix = message.topic[len(self.root) + 1:]
        self._handler(suffix, message.payload, message.retain)

    async def async_publish(self, suffix: str, payload: str, *, qos=0):
        if not self._active:
            raise RuntimeError("MQTT manager is stopped")
        # Never retain imperative commands: a reconnect must not replay them.
        # Actions use QoS 0; idempotent dashboard messages use QoS 1.
        await mqtt.async_publish(self.hass, f"{self.root}/{suffix}", payload, qos=qos, retain=False)

    @callback
    def async_stop(self):
        self._active = False
        while self._unsubscribe:
            try:
                self._unsubscribe.pop()()
            except Exception:
                _LOGGER.exception("Failed to unsubscribe from %s", self.root)
