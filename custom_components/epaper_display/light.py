"""Individually addressable, fixed-colour indicator lights."""
from homeassistant.components.light import (
    ATTR_EFFECT, ATTR_FLASH, ColorMode, LightEntity, LightEntityFeature,
)
from homeassistant.exceptions import HomeAssistantError
from .const import DOMAIN
from .entity import DisplayEntity

PARALLEL_UPDATES = 0
LEDS = [
    ("red", "ledRed", "Red LED"), ("blue", "ledBlue", "Blue LED"),
    *((str(i), f"led{i}", f"LED {i}") for i in range(1, 6)),
]


async def async_setup_entry(hass, entry, async_add_entities):
    controller = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([Indicator(controller, *spec) for spec in LEDS])


class Indicator(DisplayEntity, LightEntity):
    _attr_icon = "mdi:led-on"
    _attr_supported_color_modes = {ColorMode.ONOFF}
    _attr_color_mode = ColorMode.ONOFF
    _attr_supported_features = LightEntityFeature.EFFECT | LightEntityFeature.FLASH
    _attr_effect_list = ["Steady", "Blink"]

    def __init__(self, controller, suffix, led_id, name):
        super().__init__(controller, f"led_state_{suffix}", name)
        self.led_id = led_id

    @property
    def is_on(self):
        if self.reported == "off":
            return False
        if self.reported in ("on", "blinking", "flashing", "animated"):
            return True
        return None

    @property
    def effect(self):
        if self.reported == "blinking":
            return "Blink"
        return "Steady" if self.reported == "on" else None

    @property
    def extra_state_attributes(self):
        return {"led_state": self.reported}

    async def async_turn_on(self, **kwargs):
        if ATTR_FLASH in kwargs:
            await self._flash(kwargs[ATTR_FLASH])
        elif kwargs.get(ATTR_EFFECT) == "Blink":
            await self.display.command("led_blink", led_id=self.led_id, wait=False)
        elif kwargs.get(ATTR_EFFECT) in (None, "Steady"):
            await self.display.command("led_turn_on", led_id=self.led_id)
        else:
            raise HomeAssistantError("Choose Steady or Blink")

    async def async_turn_off(self, **kwargs):
        if ATTR_FLASH in kwargs:
            await self._flash(kwargs[ATTR_FLASH])
        else:
            await self.display.command("led_turn_off", led_id=self.led_id)

    async def _flash(self, kind):
        await self.display.command("led_flash", led_id=self.led_id,
                                   duration=2.0 if kind == "long" else 0.5, wait=False)
