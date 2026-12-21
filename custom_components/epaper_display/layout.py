"""HA owns entity bindings. Only render settings cross MQTT."""
from copy import deepcopy
import json
import re


def default_layout(entity_id=None, title=None, immediate=False):
    middle = {"id": "entity", "row": 0, "column": 1}
    if entity_id:
        middle.update(type="device", entity_id=entity_id, immediate=immediate,
                      config={"title": title or entity_id})
    else:
        middle.update(type="text", config={"text": "No entity selected"})
    return {"version": 1, "rows": 2, "columns": 2, "padding": 10, "gap": 8,
            "blocks": [
                {"id": "clock", "type": "clock", "row": 0, "column": 0,
                 "config": {"show_date": True}}, middle,
                {"id": "note", "type": "text", "row": 1, "column": 0,
                 "column_span": 2, "config": {"title": "Home Assistant",
                                             "text": "Live MQTT dashboard"}}]}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def keys(obj, allowed, where):
    check(isinstance(obj, dict), f"{where} must be an object")
    for key in obj:
        check(key in allowed, f"Unexpected field {key!r} in {where}")


def integer(obj, key, minimum, maximum, default=None):
    value = obj.get(key, default)
    check(type(value) is int and minimum <= value <= maximum,
          f"{key} must be an integer from {minimum} to {maximum}")
    return value


OPTIONS = {"clock": {"format", "show_date"}, "text": {"title", "text"},
           "graph": {"title", "precision", "unit", "samples", "interval_minutes"},
           "calendar": {"first_day", "adjacent_opacity"},
           "weather": {"city", "forecast_count", "show_rain"},
           "image": {"filename", "sizing", "dither"},
           "device": {"title", "precision", "unit"}}


def validate(layout):
    keys(layout, {"version", "rows", "columns", "padding", "gap", "blocks"}, "layout")
    integer(layout, "version", 1, 1, 1)
    rows = integer(layout, "rows", 1, 480)
    cols = integer(layout, "columns", 1, 800)
    pad = integer(layout, "padding", 0, 239, 10)
    gap = integer(layout, "gap", 0, 800, 8)
    for count, pixels in ((rows, 480), (cols, 800)):
        check(count + 2 * pad + (count - 1) * gap <= pixels, "Grid exceeds 800 x 480")
    blocks = layout.get("blocks")
    check(isinstance(blocks, list) and 1 <= len(blocks) <= 64, "Use 1 to 64 blocks")
    total_samples = 0
    occupied = []
    ids = set()
    for b in blocks:
        keys(b, {"type", "id", "row", "column", "row_span", "column_span",
                 "config", "entity_id", "immediate"}, "block")
        name = b.get("id")
        check(isinstance(name, str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", name)
              and name not in ids, f"Invalid or duplicate block ID {name!r}")
        ids.add(name)
        kind = b.get("type")
        check(isinstance(kind, str) and kind in OPTIONS, f"Unsupported type in {name}")
        r = integer(b, "row", 0, rows - 1)
        c = integer(b, "column", 0, cols - 1)
        bottom = r + integer(b, "row_span", 1, rows - r, 1)
        right = c + integer(b, "column_span", 1, cols - c, 1)
        for y, x, end_y, end_x, other in occupied:
            check(bottom <= y or right <= x or r >= end_y or c >= end_x,
                  f"Blocks {name} and {other} overlap")
        occupied.append((r, c, bottom, right, name))
        cfg = b.get("config", {})
        keys(cfg, OPTIONS[kind] | {"border"}, name)
        for key in ("title", "text", "unit"):
            v = cfg.get(key, "")
            check(isinstance(v, str) and len(v) <= (2048 if key == "text" else 255),
                  f"Invalid {key} in {name}")
        check(type(cfg.get("border", True)) is bool and type(cfg.get("show_date", True)) is bool
              and type(b.get("immediate", False)) is bool, f"Expected booleans in {name}")
        check(cfg.get("format", "24h") in ("12h", "24h"), "Use 12h or 24h")
        integer(cfg, "precision", 0, 6, 0)
        if kind == "calendar":
            check(cfg.get("first_day","Default") in ("Default","Monday","Tuesday","Wednesday",
                  "Thursday","Friday","Saturday","Sunday"), "Invalid start of week")
            integer(cfg,"adjacent_opacity",-1,100,-1)
            check("entity_id" not in b and "immediate" not in b, "Calendar uses Pi time")
        if kind == "graph":
            total_samples += integer(cfg, "samples", 2, 288, 96)
            integer(cfg, "interval_minutes", 1, 1440, 15)
            check(total_samples <= 1440, "Use at most 1440 graph samples across the dashboard")
        if kind == "weather":
            city = cfg.get("city", "")
            check(isinstance(city, str) and city.isprintable() and ";" not in city
                  and len(city.strip()) != 1 and len(city) <= 100, f"Choose one city in {name}")
            integer(cfg, "forecast_count", 0, 8, 3)
            check(type(cfg.get("show_rain", True)) is bool, "Invalid rain toggle")
            check("entity_id" not in b and "immediate" not in b, "Weather uses the Pi weather source")
        if kind == "image":
            filename = cfg.get("filename")
            check(isinstance(filename, str) and 1 <= len(filename) <= 255
                  and filename.isprintable() and "\\" not in filename
                  and all(part and not part.startswith(".") for part in filename.split("/"))
                  and filename.lower().endswith((".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp")),
                  f"Choose a relative image filename in {name}")
            check(cfg.get("sizing", "fit") in ("fit", "fill", "stretch")
                  and type(cfg.get("dither", True)) is bool, f"Invalid image settings in {name}")
            check("entity_id" not in b and "immediate" not in b, "Images use local files")
        if kind in ("device","graph") or "entity_id" in b:
            e = b.get("entity_id")
            check(kind != "clock" and isinstance(e, str) and len(e) <= 255
                  and re.fullmatch(r"[a-z0-9_]+\.[a-z0-9_]+", e), f"Invalid entity_id in {name}")
        else:
            check("immediate" not in b, f"{name} needs an entity for immediate updates")
    check(len(json.dumps(layout, ensure_ascii=False).encode()) <= 49152, "Layout exceeds 48 KiB")
    return deepcopy(layout)


def for_pi(layout):
    result = deepcopy(layout)
    for b in result["blocks"]:
        b.pop("entity_id", None)
        b.pop("immediate", None)
    return result
