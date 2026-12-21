"""Physical button gestures. Retained state snapshots never generate presses."""
from homeassistant.components.event import EventDeviceClass, EventEntity
from homeassistant.core import callback
from .const import DOMAIN, EVENT_DEVICE
from .entity import DisplayEntity

PARALLEL_UPDATES = 0
GESTURES = {"button_clicked": "press_start", "button_held": "held", "button_released": "press_end"}


async def async_setup_entry(hass, entry, async_add_entities):
    display = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([Gesture(display, i) for i in range(1, 5)])


class Gesture(DisplayEntity, EventEntity):
    _attr_device_class = EventDeviceClass.BUTTON
    _attr_event_types = list(GESTURES.values())

    def __init__(self, controller, number):
        super().__init__(controller, f"button_{number}_event", f"Button {number}")
        self.button_id = f"button{number}"

    async def async_added_to_hass(self):
        await super().async_added_to_hass()
        self.async_on_remove(self.hass.bus.async_listen(EVENT_DEVICE, self._gesture))

    @callback
    def _gesture(self, event):
        data = event.data
        if data.get("entry_id") != self.display.entry_id or data.get("data") != self.button_id:
            return
        kind = GESTURES.get(data.get("name"))
        if kind and self.available:
            self._trigger_event(kind)
            self.async_write_ha_state()
