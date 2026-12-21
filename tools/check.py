"""Hardware-independent HA release checks."""
from pathlib import Path
import json
import subprocess
import runpy
ha = Path("custom_components/epaper_display")
for p in [Path("hacs.json"),*ha.rglob("*.json")]:
    json.loads(p.read_text())
for js in (ha/"frontend").glob("*.js"):
    subprocess.run(["node","--input-type=module","--check"],input=js.read_bytes(),check=True)
layout=runpy.run_path(str(ha/"layout.py"))
layout["validate"](layout["default_layout"]())
layout["validate"]({"rows":1,"columns":2,"blocks":[
    dict(id="cal",type="calendar",row=0,column=0),
    dict(id="line",type="graph",row=0,column=1,entity_id="sensor.temperature")]})
assert (ha/"brand/icon.png").is_file()
