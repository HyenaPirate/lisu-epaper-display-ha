"""Native software update entity for the Pi app, separate from HACS."""
import asyncio
from homeassistant.components.update import UpdateEntity, UpdateEntityFeature
from homeassistant.exceptions import HomeAssistantError
from .const import DOMAIN
from .entity import DisplayEntity

PARALLEL_UPDATES = 1


async def async_setup_entry(hass, entry, async_add_entities):
    controller = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([PiUpdate(controller, "software_update", "Pi software")])


class PiUpdate(DisplayEntity, UpdateEntity):
    _attr_supported_features = UpdateEntityFeature.INSTALL | UpdateEntityFeature.RELEASE_NOTES

    @property
    def info(self):
        return self.reported if isinstance(self.reported, dict) else {}

    @property
    def available(self):
        return super().available and self.info.get("protocol")==1

    @property
    def installed_version(self):
        return self.info.get("installed_version")

    @property
    def latest_version(self):
        return self.info.get("latest_version")

    @property
    def release_url(self):
        return self.info.get("release_url")

    @property
    def extra_state_attributes(self):
        return {"phase": self.info.get("status"), "last_error":self.info.get("error"),
                "protocol": self.info.get("protocol")}

    async def async_release_notes(self):
        return self.info.get("notes","")

    async def async_install(self, version, backup, **kwargs):
        wanted = self.latest_version
        if not wanted or (version and version != wanted) or wanted==self.installed_version:
            raise HomeAssistantError("Check for a newer stable Pi version first")
        await self.display.command("update_install", target=wanted)
        for _ in range(300):
            await asyncio.sleep(2)
            status = self.info.get("status")
            if status in ("failed","blocked") or (status=="idle" and self.info.get("error")):
                raise HomeAssistantError(self.info.get("error") or "Pi update failed")
            if self.available and self.installed_version==wanted and status!="testing":
                return
        raise HomeAssistantError("No confirmed Pi startup. Check the display service log.")
