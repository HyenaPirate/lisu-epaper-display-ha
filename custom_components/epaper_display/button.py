"""One-shot display controls."""
from homeassistant.components.button import ButtonEntity
from .const import DOMAIN
from .entity import DisplayEntity

PARALLEL_UPDATES = 1


async def async_setup_entry(hass, entry, async_add_entities):
    display = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([Beep(display, "audio_beep", "Beep"), Check(display, "update_check", "Check Pi updates")])


class Beep(DisplayEntity, ButtonEntity):
    _attr_icon = "mdi:volume-high"

    async def async_press(self):
        await self.display.command("audio_beep", wait=False)


class Check(DisplayEntity, ButtonEntity):
    _attr_icon = "mdi:update"

    async def async_press(self):
        await self.display.command("update_check")
