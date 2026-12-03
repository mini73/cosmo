"""Synthetic local acceptance with the URL gateway and local semantic model stopped."""
import hashlib,subprocess
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen
from uuid import uuid4
import g1
from search_g2 import login
cmd=["docker","compose","-p","gyeol-part2-test","--profile","semantic"]
login()
try:
    with urlopen(g1.base+"/api/v1/retention"):raise AssertionError("anonymous retention access")
except HTTPError as e:assert e.code==401
private=Path("runtime/part2-test-password").read_text().strip().encode()
secret=Path("secrets/db_password").read_bytes().strip()
logs=subprocess.check_output(cmd+["logs","--no-color","web-api","worker","loopback","maintenance","db"])
assert all(token not in logs for token in [private,secret,g1.csrf.encode()])
before=g1.call("/api/v1/assistant/state")["dispatches"]
raw="오프라인 합성 원본".encode();k=uuid4().hex
g1.call("/api/v1/batches",dict(key=k,files=[dict(key="one",name="오프라인.txt",size=len(raw),sha256=hashlib.sha256(raw).hexdigest())]))
v=g1.call("/api/v1/batches/"+k+"/files/one",raw,True)["version"]
assert g1.call("/api/v1/originals/"+v)==raw
answer=g1.call("/api/v1/search?q=WPA2");assert len(answer["results"])==3 and answer["semantic_limit"]
assert g1.call("/api/v1/map")["documents"] and g1.call("/api/v1/planner")["items"]
assert before==g1.call("/api/v1/assistant/state")["dispatches"]
print("URL gateway and encoder stopped: local store/search/map/calendar passed, anonymous access rejected, checked service logs contained none of three synthetic credentials")
