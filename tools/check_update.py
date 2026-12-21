"""Small controller contract test. No HA installation or MQTT broker needed."""
import asyncio
import sys
import types
from pathlib import Path
from types import SimpleNamespace as NS
from unittest.mock import AsyncMock, patch

package = types.ModuleType("epaper_display")
package.__path__ = [str(Path("custom_components/epaper_display").resolve())]
sys.modules["epaper_display"] = package
sys.modules["homeassistant.core"] = NS(callback=lambda f:f)
sys.modules["homeassistant.helpers.device_registry"] = NS(DeviceInfo=NS)
sys.modules["homeassistant.components.update"] = NS(UpdateEntity=object,
    UpdateEntityFeature=NS(INSTALL=1, RELEASE_NOTES=2))
sys.modules["homeassistant.exceptions"] = NS(HomeAssistantError=RuntimeError)
from epaper_display.update import PiUpdate


async def run():
    report = dict(installed_version="1.0.0", latest_version="1.0.1", protocol=1,
                  notes="Test release", status="available")
    display = NS(root="epaper-display", name="Test Pi", availability="online",
                 states={"software_update":report}, command=AsyncMock())
    entity=PiUpdate(display,"software_update","Pi software")
    assert entity.available and await entity.async_release_notes()=="Test release"
    async def restart(_):
        report.update(status="idle",installed_version="1.0.1")
    with patch.object(asyncio,"sleep",restart):
        await entity.async_install(None,False)
    display.command.assert_awaited_once_with("update_install",target="1.0.1")
    display.availability="offline"
    assert not entity.available


asyncio.run(run())
