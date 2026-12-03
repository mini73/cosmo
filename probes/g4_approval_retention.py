"""Verify that erasing a synthetic source removes its quotes but preserves the owner's approval."""
import time
from urllib.error import HTTPError
from search_g2 import login
import g1
login()
from g3_planner import upload,read,post,key
v=upload("삭제 회귀 합성 과제","제출 마감 2026-12-04")
for _ in range(80):
    proposal=next((p for p in read()["proposals"] if p["version"]==v),None)
    if proposal:break
    time.sleep(.25)
assert proposal
saved=post("/proposals/"+proposal["id"]+"/approve",revision=proposal["revision"],key=key(),fields=proposal["draft"])
path="/api/v1/retention/"+v
before=next(i for i in g1.call("/api/v1/planner")["items"] if i["id"]==saved["item"])
g1.call(path+"/trash",{});impact=g1.call(path+"/impact")
assert impact["confirmed"]==1
g1.call(path+"/purge",dict(confirmation=impact["confirmation"]))
for _ in range(60):
    if g1.call(path+"/status")["state"]=="done":break
    time.sleep(.2)
assert g1.call(path+"/status")["state"]=="done"
after=next(i for i in g1.call("/api/v1/planner")["items"] if i["id"]==before["id"])
assert after["fields"]==before["fields"] and after["proposal"]==before["proposal"] and after["source_deleted"]
try:g1.call("/api/v1/extractions/"+v+"/1")
except HTTPError as e:assert e.code==410
else:raise AssertionError("permanently erased source was readable")
print("approved item, provenance and confirmed fields retained; deleted citation returns 410")
