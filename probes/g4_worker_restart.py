"""Recheck the committed result on the synthetic layout-A volume after the startup race fix."""
import json,subprocess
from pathlib import Path
from g4_pair import compose
from search_g2 import login
import g1
project="gyeol-g4-design-clock-a"
saved=json.loads(Path("runtime/g4-design-a.json").read_text())
try:
    compose(project,"up","-d","--wait","--pull","never")
    for _ in range(3):
        compose(project,"restart","db","worker","web-api","semantic-worker")
        compose(project,"up","-d","--wait","--pull","never")
        login()
        data=g1.call("/api/v1/planner");items=[i for i in data["items"] if i["proposal"]==saved["proposal"]]
        assert data["today"]=="2026-11-25" and len(items)==1 and items[0]["id"]==saved["item"] and items[0]["fields"]["date"]==saved["date"]
        assert compose(project,"ps","--status","running","-q","worker",capture_output=True,text=True).stdout.strip()
finally:compose(project,"stop")
print("same item persisted on layout A and extraction worker remained available across three concurrent restarts")
