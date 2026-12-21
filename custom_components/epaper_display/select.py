"""Show the active mode, including changes made outside Home Assistant."""
from homeassistant.components.select import SelectEntity
from .const import DOMAIN
from .entity import DisplayEntity

PARALLEL_UPDATES = 1


async def async_setup_entry(hass, entry, async_add_entities):
    display = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([Mode(display, "mode_current", "Mode")])


class Mode(DisplayEntity, SelectEntity):
    _attr_icon = "mdi:monitor-dashboard"
    _attr_options = ["Clock", "Dashboard", "OfflineDashboard"]

    @property
    def current_option(self):
        return self.reported if self.reported in self._attr_options else None

    async def async_select_option(self, option):
        await self.display.command("mode_set", mode_name=option)
