"""MQTT wire format; deliberately independent of Home Assistant."""
import json
import re


def normalize_root(value: str) -> str:
    root = value.strip().strip("/")
    if not re.fullmatch(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*", root):
        raise ValueError("Invalid MQTT topic root")
    return root


def decode(payload: str):
    try:
        return json.loads(payload, parse_constant=_reject_constant)
    except (ValueError, RecursionError):
        return payload


def _reject_constant(value):
    raise ValueError(value)


def encode_action(name: str, arguments: dict, request_id=None) -> str:
    if not isinstance(name, str) or not name.strip():
        raise ValueError("Action name must not be empty")
    if not isinstance(arguments, dict) or not all(isinstance(k, str) for k in arguments):
        raise ValueError("Arguments must be an object with named keys")
    command = {"name": name.strip(), "arguments": arguments}
    if request_id is not None:
        if not isinstance(request_id, str) or not 1 <= len(request_id) <= 128:
            raise ValueError("Invalid request ID")
        command["request_id"] = request_id
    encoded = json.dumps(command, allow_nan=False)
    if len(encoded.encode()) > 16384:
        raise ValueError("Action exceeds the Pi command size limit")
    return encoded
