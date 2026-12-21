"""Measurements from the Pi's existing SensorManager."""
from math import isfinite

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.const import (
    EntityCategory, PERCENTAGE, UnitOfFrequency, UnitOfPressure,
    UnitOfTemperature, UnitOfTime,
)
from .const import DOMAIN
from .entity import DisplayEntity

PARALLEL_UPDATES = 0

ENVIRONMENT = [
    ("sensor_temperature_c", "Temperature", SensorDeviceClass.TEMPERATURE, UnitOfTemperature.CELSIUS),
    ("sensor_humidity_percent", "Humidity", SensorDeviceClass.HUMIDITY, PERCENTAGE),
    ("sensor_pressure_hpa", "Pressure", SensorDeviceClass.ATMOSPHERIC_PRESSURE, UnitOfPressure.HPA),
]
DIAGNOSTICS = [
    ("sensor_cpu_temperature_c", "CPU temperature", SensorDeviceClass.TEMPERATURE, UnitOfTemperature.CELSIUS),
    ("sensor_cpu_usage_percent", "CPU usage", None, PERCENTAGE),
    ("sensor_ram_usage_percent", "RAM usage", None, PERCENTAGE),
    ("sensor_disk_usage_percent", "Disk usage", None, PERCENTAGE),
    ("sensor_cpu_frequency_mhz", "CPU frequency", SensorDeviceClass.FREQUENCY, UnitOfFrequency.MEGAHERTZ),
    ("sensor_uptime_seconds", "Uptime", SensorDeviceClass.DURATION, UnitOfTime.SECONDS),
    ("display_partial_refresh_count", "Partial refreshes", None, None),
]


async def async_setup_entry(hass, entry, async_add_entities):
    display = hass.data[DOMAIN][entry.entry_id]
    async_add_entities(
        [Reading(display, *spec) for spec in ENVIRONMENT]
        + [Reading(display, *spec, diagnostic=True) for spec in DIAGNOSTICS]
    )


class Reading(DisplayEntity, SensorEntity):
    def __init__(self, display, key, name, device_class, unit, diagnostic=False):
        super().__init__(display, key, name)
        self._attr_device_class = device_class
        self._attr_native_unit_of_measurement = unit
        if key not in ("sensor_uptime_seconds", "display_partial_refresh_count"):
            self._attr_state_class = SensorStateClass.MEASUREMENT
        if diagnostic:
            self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        value = self.reported
        if type(value) is int or (type(value) is float and isfinite(value)):
            return value
        return None
