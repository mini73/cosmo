"""Run on the isolated G1 synthetic Compose volumes."""
import hashlib,io,json,time,uuid
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from reportlab.pdfgen.canvas import Canvas
import g1
from search_g2 import login

def enroll(name,raw):
    batch=uuid.uuid4().hex
    g1.call("/api/v1/batches",{"key":batch,"files":[dict(key="file",name=name,size=len(raw),sha256=hashlib.sha256(raw).hexdigest())]})
    return g1.call("/api/v1/batches/"+batch+"/files/file",raw,True)["version"]

def find(q,**filters):return g1.call("/api/v1/search?"+urlencode(dict(q=q,**filters)))["results"]
def denied(path,data,status):
    try:g1.call(path,data)
    except HTTPError as e:assert e.code==status,(e.code,status);return
    raise AssertionError("expected status "+str(status))

if __name__=="__main__":
    login()
    stream=io.BytesIO();pdf=Canvas(stream,invariant=1);pdf.drawString(30,700,"U001 security lecture")
    pdf.showPage();pdf.drawString(30,700,"WPA2 network security");pdf.save()
    versions=[enroll("U001 lecture.pdf",stream.getvalue()),enroll("U002 reference.md",b"# WPA2 authentication"),
              enroll("U003 lab.txt","WPA2 실습 안내. 마감 미기재.".encode()),enroll("U005 assignment.txt","별도 과제 마감 12월 4일".encode())]
    for _ in range(60):
        results=find("WPA2")
        if len(results)==3:break
        time.sleep(1)
    assert {r["source"] for r in results}==set(versions[:3])
    assert next(r for r in results if r["source"]==versions[0])["anchor"]["page"]==2
    v=versions[2];path="/api/v1/files/"+v+"/edits"
    first=g1.call(path);rev=first["revision"]
    fields=dict(first["fields"],note="수정회귀검증",classification=["수업","과제"],tags=["실습"],document_date="2024-09-12")
    saved=g1.call(path,dict(revision=rev,fields=fields))
    denied(path,dict(revision=rev,fields={"note":"stale"}),409)
    assert find("수정회귀검증",tag="과제",date_kind="document",start="2024-09-01",end="2024-09-30")[0]["source"]==v
    assert not find("수정회귀검증",date_kind="document",start="2025-01-01")
    g1.call("/api/v1/files/"+v+"/rules",dict(scope="document",match_class="",label="제외항목",reason="합성 사용자 지정",excluded=True))
    assert g1.call(path)["rules"]
    g1.call(path,dict(revision=saved["revision"],undo=True))
    assert not find("수정회귀검증")
    assert g1.call(path)["sha256"]==first["sha256"]
    g1.call("/api/v1/assistant/resume",{})
    denied("/api/v1/assistant/ask",{"question":"마감은?","source":v},403)
    g1.call("/api/v1/assistant/pause",{})
    denied("/api/v1/assistant/ask",{"source":v},409)
    assert len(find("WPA2"))==3
    g1.call("/api/v1/assistant/resume",{})
    Path("runtime/g2-fixtures.json").write_text(json.dumps(versions))
    print("WPA2 3 documents, PDF page 2, revision 409, period, rule, undo, original digest, AI denial and pause passed")
