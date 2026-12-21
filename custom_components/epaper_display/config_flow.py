"""Register a display using its actual MQTT topic root."""
import voluptuous as vol
from homeassistant import config_entries
from .const import CONF_TOPIC_ROOT, DEFAULT_TOPIC_ROOT, DOMAIN
from .protocol import normalize_root


class EpaperDisplayConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        errors = {}
        if user_input is not None:
            try:
                root = normalize_root(user_input[CONF_TOPIC_ROOT])
            except ValueError:
                errors[CONF_TOPIC_ROOT] = "invalid_topic_root"
            else:
                await self.async_set_unique_id(root)
                self._abort_if_unique_id_configured()
                return self.async_create_entry(
                    title=user_input["name"].strip() or "E-Paper Display",
                    data={CONF_TOPIC_ROOT: root},
                )
        values = user_input or {}
        return self.async_show_form(
            step_id="user",
            data_schema=vol.Schema({
                vol.Required("name", default=values.get("name", "E-Paper Display")): str,
                vol.Required(CONF_TOPIC_ROOT, default=values.get(CONF_TOPIC_ROOT, DEFAULT_TOPIC_ROOT)): str,
            }),
            errors=errors,
        )
