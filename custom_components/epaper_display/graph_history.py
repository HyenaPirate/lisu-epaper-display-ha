"""Fixed-interval samples independent of whether the display is connected."""
import asyncio
import math
import time

from homeassistant.core import callback
from homeassistant.helpers.storage import Store
from .const import DOMAIN


def key(block):
    return block["entity_id"] + "@" + str(block.get("config", {}).get("interval_minutes", 15))


def number(value):
    try:
        n = float(value)
        return n if math.isfinite(n) and abs(n) <= 1e100 else None
    except (ValueError, TypeError, OverflowError):
        return None


class GraphHistory:
    def __init__(self, hass, entry, changed):
        self.hass = hass
        self.store = Store(hass, 1, f"{DOMAIN}.graphs.{entry.entry_id}")
        self.changed = changed
        self.timer = None
        self.series = {}
        self.limits = {}

    async def start(self, layout):
        raw = await self.store.async_load()
        if isinstance(raw, dict):
            for name, record in raw.items():
                try:
                    points = []
                    for stamp, value in record["points"][-288:]:
                        if type(stamp) is int and 0 < stamp <= time.time() and (not points or stamp > points[-1][0]):
                            points.append([stamp, number(value)])
                    self.series[name] = {"unit": str(record["unit"])[:64], "points": points}
                except (KeyError, TypeError, ValueError):
                    continue
        self.configure(layout)

    @callback
    def stop(self):
        if self.timer:
            self.timer.cancel()
            self.timer = None

    @callback
    def configure(self, layout):
        self.stop()
        limits = {}
        for b in layout["blocks"]:
            if b["type"] == "graph":
                k = key(b)
                limits[k] = max(limits.get(k, 0), b.get("config", {}).get("samples", 96))
        self.limits = limits
        old = self.series
        self.series = {}
        for k, count in limits.items():
            row = old.get(k, {"points": [], "unit": ""})
            self.series[k] = {"points": row["points"][-count:], "unit": row["unit"]}
        self._tick(self.series != old)

    def _read(self, entity):
        state = self.hass.states.get(entity)
        if state is None:
            return None, "", entity
        value = number(state.state)
        unit = str(state.attributes.get("unit_of_measurement") or "")[:64]
        return value, unit, str(state.attributes.get("friendly_name") or entity)[:120]

    @callback
    def _tick(self, dirty=False):
        now = int(time.time())
        for k, limit in self.limits.items():
            entity, minutes = k.rsplit("@", 1)
            step = int(minutes)*60
            record = self.series[k]
            # Make new lists so asynchronous storage and MQTT snapshots stay stable.
            points = [p for p in record["points"] if now-limit*step < p[0] <= now]
            if points != record["points"]:
                dirty = True
            if points and points[-1][0]//step == now//step and points[-1][1] is not None:
                record["points"] = points
                continue
            value, unit, _ = self._read(entity)
            if value is not None and record["unit"] != unit:
                if any(p[1] is not None for p in points):
                    points = []
                record["unit"] = unit
            if points and points[-1][0]//step == now//step:
                if value is None:
                    record["points"] = points
                    continue
                points.pop()
            record["points"] = (points + [[now, value]])[-limit:]
            dirty = True
        if dirty:
            self.store.async_delay_save(self.snapshot, 1)
            self.changed()
        if self.limits:
            self.timer = asyncio.get_running_loop().call_later(60-time.time()%60+.1, self._tick)

    @callback
    def snapshot(self):
        return {k: dict(v) for k, v in self.series.items()}

    def payload(self, block):
        cfg = block.get("config", {})
        value, unit, name = self._read(block["entity_id"])
        record = self.series.get(key(block))
        if record:
            points = record["points"][-cfg.get("samples",96):]
            unit = record["unit"]
        else:
            # Preview a draft without starting or mutating its history.
            points = [[int(time.time()), value]]
        return {"points": points, "unit": unit, "name": name}
