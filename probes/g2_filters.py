import time
import uuid
from urllib.parse import urlencode
from pathlib import Path
import json
import g1
from g2_flows import find,enroll
from search_g2 import login

login()
sources=json.loads(Path("runtime/g2-fixtures.json").read_text())
v=sources[2];path="/api/v1/files/"+v+"/edits"
start=g1.call(path);old="테스트이전"+uuid.uuid4().hex[:8];new="통합"+old
fields=dict(start["fields"],tags=[old],courses=["네트워크"],document_kind="실습",projects=["검증"],bundles=["B-G2"])
g1.call(path,dict(revision=start["revision"],fields=fields))
g1.call("/api/v1/tags/merge",{"old":old,"new":new})
state=g1.call(path);assert state["fields"]["tags"]==[new]
assert find("WPA2",axis="courses",label="네트워크",bundle="B-G2",tag=new)[0]["source"]==v
assert not any(r["source"]==v for r in find("WPA2",unclassified="1"))
g1.call(path,dict(revision=state["revision"],fields=start["fields"]))
assert find("eval-002.csv")[0]["title"]=="eval-002.csv"
cells=find("Room 1002",format="csv")
assert cells[0]["anchor"]=={"row":2,"column":2},cells[:1]
a=enroll("G2-expenses.txt","회의 비용 정산 절차. 영수증으로 출장비를 돌려받는 방법".encode())
for _ in range(35):
    result=g1.call("/api/v1/search?"+urlencode({"q":"비용 청구","scope":a}))
    if not result["semantic_limit"] and result["results"]:break
    time.sleep(1)
alt=g1.call("/api/v1/search?"+urlencode({"q":"travel reimbursement","scope":a}))
assert any(r["source"]==a for r in alt["similar"]),alt
print("filename, CSV B2, class axis, tag merge, bundle, unclassified and cross-lingual semantic candidate passed")
