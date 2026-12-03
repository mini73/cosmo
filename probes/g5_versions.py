"""Synthetic HTTP round trips for extracted members, Office copies, feedback and consent."""
import hashlib
import io
import json
import time
from urllib.error import HTTPError
from urllib.request import Request
from uuid import uuid4
from zipfile import ZipFile

import g1
from search_g2 import login


def store(name, raw, parent=None):
    key = uuid4().hex
    item = dict(key="src",name=name,size=len(raw),sha256=hashlib.sha256(raw).hexdigest())
    if parent: item.update(previous=parent,require_current=True)
    g1.call("/api/v1/batches",dict(key=key,files=[item]))
    path=f"/api/v1/batches/{key}/files/src"
    result=g1.call(path,raw,True)
    assert g1.call(path,raw,True)==result
    return result["version"]


def preview(parent, old, new):
    request=Request(g1.base+"/api/v1/originals/"+parent+"/word-copy",
        data=json.dumps(dict(old=old,new=new)).encode(),headers={"Content-Type":"application/json",
        "Origin":g1.base,"X-CSRF-Token":g1.csrf})
    with g1.client.open(request) as response: return response.read()


def main():
    login()
    marker=uuid4().hex
    buf=io.BytesIO()
    with ZipFile(buf,"w") as z:
        z.writestr("word/document.xml",'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>'+marker+'</w:t></w:r></w:p></w:body></w:document>')
    raw=buf.getvalue()
    parent=store("copy.docx",raw)
    a=preview(parent,marker,"first")
    b=preview(parent,marker,"second")
    assert g1.call("/api/v1/originals/"+parent)==raw
    child=store("copy.docx",a,parent)
    assert g1.call("/api/v1/originals/"+child)==a
    try: store("copy.docx",b,parent)
    except HTTPError as e: assert e.code==409
    else: raise AssertionError("stale parent accepted")
    term="Feedback"+marker
    first=store("A-note.txt",term.encode())
    second=store("Z-note.txt",(term+" ").encode())
    path="/api/v1/search?q="+term
    for _ in range(45):
        rows=g1.call(path)["results"]
        if len(rows)==2: break
        time.sleep(1)
    baseline=[r["source"] for r in rows]
    assert set(baseline)=={first,second}
    selected=baseline[-1]
    def mark(judgement):g1.call("/api/v1/search/feedback",dict(source=selected,query=term,judgement=judgement))
    mark("correct")
    assert g1.call(path+"&personal=1")["results"][0]["source"]==selected
    assert [r["source"] for r in g1.call(path)["results"]]==baseline
    mark("undo")
    assert [r["source"] for r in g1.call(path+"&personal=1")["results"]]==baseline
    print("DOCX preview, original bytes, retry, stale version 409; opt-in ranking and undo passed")


if __name__=="__main__":main()
