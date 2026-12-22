"""One admin-only sidebar panel shared by all displays."""
from pathlib import Path
from homeassistant.components import frontend
from homeassistant.components.http import StaticPathConfig


async def register_panel(hass):
    url = "/epaper-display-assets"
    await hass.http.async_register_static_paths([
        StaticPathConfig(url, str(Path(__file__).parent / "frontend"), False)
    ])
    frontend.async_register_built_in_panel(
        hass, component_name="custom", sidebar_title="E-Paper Displays",
        sidebar_icon="mdi:tablet-dashboard", frontend_url_path="epaper-displays",
        require_admin=True,
        config={"_panel_custom": {
            "name": "epaper-display-editor",
            "module_url": f"{url}/editor.js?v=3.0.1",
            "embed_iframe": False, "trust_external": False,
        }},
    )
