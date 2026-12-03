"""Use only with the synthetic Compose owner and volumes."""
import hashlib, time
from urllib.error import HTTPError
from uuid import uuid4
import g1
from search_g2 import login

def denied(path,status):
    try:g1.call(path)
    except HTTPError as e:assert e.code==status,e.code
    else:raise AssertionError(path)

def main():
    login()
    marker=uuid4().hex
    raw=("합성 휴지통 "+marker).encode()
    g1.call("/api/v1/batches",dict(key=marker,files=[dict(key="source",name="retention-test.txt",size=len(raw),sha256=hashlib.sha256(raw).hexdigest())]))
    v=g1.call("/api/v1/batches/"+marker+"/files/source",raw,True)["version"]
    url="/api/v1/retention/"+v
    for _ in range(60):
        try:g1.call("/api/v1/extractions/"+v+"/1");break
        except HTTPError:time.sleep(.25)
    assert g1.call("/api/v1/originals/"+v)==raw
    g1.call(url+"/trash",{})
    for path in ["/api/v1/originals/"+v,"/api/v1/extractions/"+v+"/1"]:denied(path,404)
    assert all(d["version"]!=v for d in g1.call("/api/v1/map")["documents"])
    assert any(d["id"]==v for d in g1.call("/api/v1/retention")["trash"])
    g1.call(url+"/restore",{})
    assert g1.call("/api/v1/originals/"+v)==raw
    assert any(d["version"]==v for d in g1.call("/api/v1/map")["documents"])
    g1.call(url+"/trash",{})
    impact=g1.call(url+"/impact")
    g1.call(url+"/purge",{"confirmation":impact["confirmation"]})
    for _ in range(60):
        if g1.call(url+"/status")["state"]=="done":break
        time.sleep(.25)
    assert g1.call(url+"/status")["state"]=="done"
    denied("/api/v1/originals/"+v,410)
    print("trash excludes original, extraction and map; restore keeps identity; confirmed purge completes")
if __name__=="__main__":main()
