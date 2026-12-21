"""E-Paper Display integration lifecycle."""
import logging
from homeassistant.components import mqtt, websocket_api
from .management import manage
from .media import MediaView
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.const import Platform
from homeassistant.exceptions import ConfigEntryError, ConfigEntryNotReady
from .const import CONF_TOPIC_ROOT, DOMAIN
from .display_controller import DisplayController
from .services import async_setup_services
from .panel import register_panel


PLATFORMS = [
    Platform.LIGHT, Platform.SELECT, Platform.BUTTON,
    Platform.UPDATE, Platform.SENSOR, Platform.BINARY_SENSOR, Platform.EVENT,
]


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    hass.data.setdefault(DOMAIN, {})
    hass.http.register_view(MediaView())
    async_setup_services(hass)
    websocket_api.async_register_command(hass, manage)
    try:
        await register_panel(hass)
    except Exception:
        logging.getLogger(__name__).exception("E-Paper editor unavailable. MQTT services remain enabled.")
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    if CONF_TOPIC_ROOT not in entry.data:
        raise ConfigEntryError("Legacy display entry: remove it and register its actual MQTT topic root again")
    if not await mqtt.async_wait_for_mqtt_client(hass):
        raise ConfigEntryNotReady("Home Assistant MQTT client is unavailable")
    controller = DisplayController(hass, entry)
    try:
        await controller.async_start()
    except Exception as err:
        raise ConfigEntryNotReady("Could not subscribe to the display MQTT topics") from err
    hass.data[DOMAIN][entry.entry_id] = controller
    try:
        await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    except BaseException:
        hass.data[DOMAIN].pop(entry.entry_id, None)
        controller.async_stop()
        raise
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    controller = hass.data[DOMAIN].pop(entry.entry_id, None)
    if controller is not None:
        controller.async_stop()
    return True
