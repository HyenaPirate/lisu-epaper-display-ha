"""Live inputs and activity indicators."""
from homeassistant.components.binary_sensor import BinarySensorEntity
from homeassistant.const import EntityCategory
from .const import DOMAIN
from .entity import DisplayEntity

PARALLEL_UPDATES = 0
INPUTS = [
    *((f"button_{i}_pressed", f"Button {i} pressed", "mdi:gesture-tap-button") for i in range(1, 5)),
    ("audio_playing", "Audio playing", "mdi:volume-high"),
    ("display_busy", "Display busy", "mdi:monitor"),
    ("mode_switching", "Mode switching", "mdi:swap-horizontal"),
    ("sensor_bme_available", "BME280 available", "mdi:thermometer-check"),
    ("sensor_worker_running", "Sensor sampling", "mdi:pulse"),
    ("display_requires_full_refresh", "Full refresh required", "mdi:refresh"),
]


async def async_setup_entry(hass, entry, async_add_entities):
    display = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([Input(display, *spec) for spec in INPUTS])


class Input(DisplayEntity, BinarySensorEntity):
    def __init__(self, controller, key, name, icon):
        super().__init__(controller, key, name)
        self._attr_icon = icon
        if key.startswith(("sensor_", "display_")) or key == "mode_switching":
            self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def is_on(self):
        return self.reported if type(self.reported) is bool else None
