"""Expose display operations to HA automations and Developer Tools."""
import voluptuous as vol
from homeassistant.core import SupportsResponse, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.service import async_register_admin_service
from .const import DOMAIN
from .layout import default_layout


@callback
def async_setup_services(hass):
    def controller(root):
        for display in hass.data[DOMAIN].values():
            if display.root == root:
                return display
        raise HomeAssistantError(f"No loaded display with MQTT root {root!r}")

    async def send_action(call):
        await controller(call.data["topic_root"]).async_send_action(
            call.data["name"], call.data["arguments"], call.data.get("request_id")
        )

    async def set_dashboard_entity(call):
        try:
            await controller(call.data["topic_root"]).dashboard.async_set_entity(
                call.data["entity_id"], call.data.get("title"), call.data["immediate"])
        except (ValueError, RuntimeError) as err:
            raise HomeAssistantError(str(err)) from err

    async def save_layout(call):
        layout = call.data["layout"] if call.service == "set_dashboard" else default_layout()
        try:
            await controller(call.data["topic_root"]).dashboard.save(layout)
        except (ValueError, RuntimeError) as err:
            raise HomeAssistantError(str(err)) from err

    async_register_admin_service(hass, DOMAIN, "set_dashboard", save_layout,
        schema=vol.Schema({vol.Required("topic_root"): str, vol.Required("layout"): dict}))
    async_register_admin_service(hass, DOMAIN, "reset_dashboard", save_layout,
        schema=vol.Schema({vol.Required("topic_root"): str}))

    async def get_status(call):
        root = call.data.get("topic_root")
        if root is not None:
            return controller(root).snapshot()
        return {"displays": [d.snapshot() for d in hass.data[DOMAIN].values()]}

    async_register_admin_service(hass, DOMAIN, "send_action", send_action,
        schema=vol.Schema({vol.Required("topic_root"): str, vol.Required("name"): str,
                           vol.Optional("request_id"): str, vol.Optional("arguments", default=dict): dict}))
    async_register_admin_service(hass, DOMAIN, "set_dashboard_entity", set_dashboard_entity,
        schema=vol.Schema({vol.Required("topic_root"): str, vol.Required("entity_id"): str,
                           vol.Optional("title"): str,
                           vol.Optional("immediate", default=False): bool}))
    async_register_admin_service(hass, DOMAIN, "get_status", get_status,
        schema=vol.Schema({vol.Optional("topic_root"): str}),
        supports_response=SupportsResponse.ONLY)
