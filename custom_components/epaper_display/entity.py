"""One physical device for each MQTT root, shared by all entity platforms."""
from homeassistant.core import callback
from homeassistant.helpers.device_registry import DeviceInfo
from .const import DOMAIN


class DisplayEntity:
    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, controller, key, name):
        super().__init__()
        self.display = controller
        self.key = key
        self._attr_name = name
        self._attr_unique_id = f"{controller.root}:{key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, controller.root)},
            name=controller.name,
            model="E-Paper Display",
        )

    @property
    def available(self):
        return self.display.availability == "online"

    @property
    def reported(self):
        return self.display.states.get(self.key)

    async def async_added_to_hass(self):
        await super().async_added_to_hass()
        self.async_on_remove(self.display.subscribe(self._update_report))

    @callback
    def _update_report(self, key):
        if key is None or key == self.key:
            self.async_write_ha_state()
