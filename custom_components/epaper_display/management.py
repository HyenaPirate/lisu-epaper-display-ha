"""Admin channel for Pi settings, rules and commands and screen snapshots."""
import asyncio
from uuid import uuid4

import voluptuous as vol
from homeassistant.components import websocket_api

from .const import DOMAIN
from .media_store import references

from .layout import validate, for_pi
from .panel_wire import pack, unpack


MEDIA_OPS = ["files", "upload", "sync", "sample", "copy", "remove"]


class PanelClient:
    def __init__(self, display):
        self.display = display
        self.pending = {}

    def stop(self):
        for future in self.pending.values():
            if not future.done():
                future.set_exception(RuntimeError("Display unloaded"))

    def receive(self, packet):
        try:
            reply = unpack(packet)
            future = self.pending.get(reply.get("id")) if isinstance(reply, dict) else None
        except (TypeError, ValueError, RecursionError):
            return
        if future and not future.done():
            future.set_result(reply)

    async def request(self, operation, args):
        if operation in MEDIA_OPS:
            return await self.display.media.handle(operation, args)
        if self.display.availability == "offline":
            raise ValueError("Display reports offline")
        if len(self.pending) >= 5:
            raise ValueError("Previous requests are still pending")
        if operation == "preview" and args.get("mode") == "Dashboard":
            layout = validate(args.get("layout"))
            bindings = [b for b in layout["blocks"] if "entity_id" in b]
            args = dict(args, layout=for_pi(layout), data=self.display.dashboard._values(bindings))
        if operation == "apply" and args.get("mode") == "Dashboard":
            dash = self.display.dashboard
            if args.get("saved_layout") != dash.layout:
                raise ValueError("Dashboard changed. Reload the saved dashboard before continuing.")
            args = dict(args)
            args.pop("saved_layout")
        if operation in ("preview", "apply", "save", "rule"):
            keys = references([args.get("changes"), args.get("replacement"), args.get("layout"), args.get("saved_layout")])
            if args.get("mode") == "Picture" and "picture_image" not in args.get("changes", {}):
                keys |= references({"picture_image": args.get("expected", {}).get("picture_image")})
            await self.display.media.ensure(keys)
        rid = uuid4().hex
        future = asyncio.get_running_loop().create_future()
        self.pending[rid] = future
        try:
            request = pack({"id": rid, "operation": operation, "args": args})
            async with asyncio.timeout(140 if operation == "media_pull" else 30 if operation == "media_list" else 12):
                await self.display.mqtt.async_publish("panel/request", request)
                result = await future
        finally:
            self.pending.pop(rid, None)
        if "error" in result:
            raise ValueError(result["error"])
        return result["value"]


@websocket_api.websocket_command({
    vol.Required("type"): "epaper_display/manage",
    vol.Required("entry_id"): str,
    vol.Required("operation"): vol.In(MEDIA_OPS + ["read", "images", "preview", "frame", "console", "save", "rule", "apply"]),
    vol.Optional("args", default=dict): dict,
})
@websocket_api.async_response
async def manage(hass, connection, msg):
    if not connection.user.is_admin:
        connection.send_error(msg["id"], "unauthorized", "Administrator required")
        return
    display = hass.data[DOMAIN].get(msg["entry_id"])
    if display is None:
        connection.send_error(msg["id"], "not_found", "Display unavailable")
        return
    try:
        value = await display.management.request(msg["operation"], msg["args"])
    except TimeoutError:
        connection.send_error(msg["id"], "timeout", "No Pi reply. Check MQTT and the Pi app before retrying.")
    except Exception as exc:
        connection.send_error(msg["id"], "panel_error", str(exc))
    else:
        connection.send_result(msg["id"], {"value": value})
