"""HA library, admin operations and one-use download tickets."""
import asyncio
import base64
import logging
import os
import secrets
import tempfile
import time
from pathlib import Path
from functools import partial
from aiohttp import web
from homeassistant.components.http import HomeAssistantView
from .media_store import Store, LIMIT, references, split

LOG = logging.getLogger(__name__)
LIB = Store("/media/epaper")
TICKETS = {}
CHUNK = 192 * 1024


class MediaView(HomeAssistantView):
    url = "/api/epaper_display/media"
    name = "api:epaper_display:media"
    requires_auth = False  # Authenticated by a single-use ticket sent to the Pi over MQTT.

    async def get(self, request):
        ticket = TICKETS.pop(request.headers.get("X-Epaper-Ticket", ""), None)
        if not ticket or ticket[0] < time.monotonic():
            raise web.HTTPForbidden()
        path = await asyncio.to_thread(LIB.path, ticket[1])
        return web.FileResponse(path, headers={"Cache-Control": "no-store",
            "Content-Disposition": "attachment", "Content-Type": "application/octet-stream"})


def read_chunk(key, offset):
    kind, name = split(key)
    if kind == "files" or name.lower().endswith(".json"):
        raise ValueError("Only images and audio can be previewed")
    info = LIB.info(key)
    if not info or info["size"] > LIMIT:
        raise ValueError("Missing or too large to preview")
    with LIB.path(key).open("rb") as f:
        f.seek(offset)
        return base64.b64encode(f.read(CHUNK)).decode()


class Media:
    def __init__(self, display):
        self.d = display
        self.lock = asyncio.Lock()
        self.timer = None
        self.uploads = {}

    def schedule(self):
        if self.timer:
            self.timer.cancel()
        self.timer = self.d.hass.async_create_background_task(self.watch(), "epaper media sync")

    async def watch(self):
        await asyncio.sleep(4)
        while self.d.availability == "online":
            try:
                await self.refresh()
            except Exception:
                LOG.warning("Media refresh failed for %s", self.d.name, exc_info=True)
            await asyncio.sleep(900)

    def stop(self):
        if self.timer:
            self.timer.cancel()
        for job in self.uploads.values():
            job[2].cancel()
            self.d.hass.async_add_executor_job(partial(job[0].unlink, missing_ok=True))
        self.uploads.clear()

    async def pi(self, op, **args):
        return await self.d.management.request("media_" + op, args)

    async def catalog(self):
        local = await asyncio.to_thread(LIB.scan)
        status = dict(files={}, free=None, required=[])
        warning = ""
        try:
            status = await self.pi("list")
        except Exception as e:
            warning = str(e) or "No reply from Pi"
        remote = status["files"]
        layout = references(self.d.dashboard.layout)
        rows = []
        for key in sorted(local.keys() | remote.keys()):
            ha, pi = local.get(key), remote.get(key)
            state = ("Pi only" if not ha else "Pi unknown" if warning else "HA only" if not pi
                     else "Synced" if ha["sha"] == pi["sha"] else "Update available"
                     if pi["tracked"] else "Conflict")
            used = set((pi or {}).get("used", []))
            if key in layout:
                used.add("HA dashboard")
            rows.append(dict(key=key, ha=ha, pi=pi, state=state, used=sorted(used)))
        return dict(rows=rows, warning=warning, free=status["free"], required=status["required"])

    async def refresh(self):
        catalog = await self.catalog()
        if catalog["warning"]:
            raise ValueError(catalog["warning"])
        required = set(catalog["required"]) | references(self.d.dashboard.layout)
        errors = []
        for row in catalog["rows"]:
            key = row["key"]
            if row["ha"] and (key in required or row["state"] == "Update available"):
                try:
                    await self.ensure({key})
                except Exception as exc:
                    errors.append(f"{key}: {exc}")
        if errors:
            raise ValueError("; ".join(errors)[:800])

    async def ensure(self, keys, force=False):
        if not keys:
            return
        async with self.lock:
            done = set()
            async def sync(key, override=False):
                if key in done:
                    return
                done.add(key)
                ha = await asyncio.to_thread(LIB.info, key)
                state = await self.pi("stat", key=key, slides=not ha)
                pi = state["info"]
                if not ha and not pi:
                    raise ValueError("Missing on HA and Pi: " + key)
                if ha and pi and ha != pi and not state["tracked"] and not override:
                    raise ValueError("Local copy differs. Review in Files first: " + key)
                slides = await asyncio.to_thread(LIB.slides, key) if ha else state["slides"]
                for slide in slides:
                    await sync(slide)
                if not ha or (ha == pi and state["tracked"]):
                    return
                if not 0 < ha["size"] <= LIMIT:
                    raise ValueError("Transfer size must be 1 byte to 64 MiB")
                token = secrets.token_hex(32)
                TICKETS[token] = (time.monotonic()+60, key)
                try:
                    await self.pi("pull", key=key, previous=(pi or {}).get("sha"), ticket=token, **ha)
                finally:
                    TICKETS.pop(token, None)
            for key in sorted(keys):
                await sync(key, force)

    async def expire(self, uid):
        job = self.uploads.pop(uid, None)
        if job:
            await asyncio.to_thread(job[0].unlink, missing_ok=True)

    async def upload(self, args):
        key = args["key"]
        dest = await asyncio.to_thread(LIB.path, key)
        uid = args.get("uid")
        if not uid:
            if len(self.uploads) >= 4:
                raise ValueError("Too many active uploads")
            def create():
                dest.parent.mkdir(parents=True, exist_ok=True)
                with tempfile.NamedTemporaryFile(dir=dest.parent, prefix=".upload-", delete=False) as f:
                    return Path(f.name)
            temp = await asyncio.to_thread(create)
            uid = secrets.token_hex(16)
            timer = asyncio.get_running_loop().call_later(600, lambda: self.d.hass.async_create_task(self.expire(uid)))
            self.uploads[uid] = (temp, key, timer)
        path, target, timer = self.uploads[uid]
        if target != key:
            raise ValueError("Upload target mismatch")
        def append():
            chunk = base64.b64decode(args["chunk"], validate=True)
            offset = path.stat().st_size
            if (not chunk or offset != args["offset"] or len(chunk)>CHUNK or offset+len(chunk)>LIMIT):
                raise ValueError("Invalid upload chunk")
            with path.open("ab") as f:
                f.write(chunk)
            if args["last"]:
                with LIB.lock:
                    if (LIB.info(key) or {}).get("sha") != args.get("previous"):
                        raise ValueError("HA file changed. Refresh files.")
                    os.chmod(path, 0o644)
                    os.replace(path, dest)
        try:
            await asyncio.to_thread(append)
        except Exception:
            timer.cancel()
            await self.expire(uid)
            raise
        if args["last"]:
            timer.cancel()
            self.uploads.pop(uid, None)
        return uid

    async def handle(self, op, args):
        if op == "files":
            return await self.catalog()
        if op == "upload":
            async with self.lock:
                return await self.upload(args)
        if op == "sync":
            await self.refresh()
            return True
        key = args["key"]
        split(key)
        if op == "sample":
            return await asyncio.to_thread(read_chunk, key, args["offset"])
        if op == "copy":
            await self.ensure({key}, force=True)
            return True
        if op == "remove":
            if key in references(self.d.dashboard.layout):
                raise ValueError("File in dashboard")
            async with self.lock:
                return await self.pi("remove", key=key, previous=args["previous"])
        raise ValueError("Unknown operation")
