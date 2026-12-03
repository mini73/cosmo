"""Synthetic-only local acceptance probe for parts 77–86."""
import hashlib
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from uuid import uuid4
import g1
from search_g2 import login

root="/api/v1/planner"
record=Path("runtime/g3-planner-results.json")
def key():return str(uuid4())
def read():return g1.call(root)
def post(path,**data):return g1.call(root+path,data)
def upload(title,body):
    batch=key()
    raw=(title+" "+batch+"\n"+body).encode()
    g1.call("/api/v1/batches",dict(key=batch,files=[dict(key="src",name=title+".txt",size=len(raw),sha256=hashlib.sha256(raw).hexdigest(),planner=True)]))
    return g1.call("/api/v1/batches/"+batch+"/files/src",raw,True)["version"]
def conflict(path,code,**data):
    try:post(path,**data)
    except HTTPError as e:
        assert e.code==code,(e.code,code)
        return json.load(e)
    raise AssertionError("expected conflict")

def verify(saved):
    d=read()
    for version,props in saved["cases"].items():
        p=next(p for p in d["proposals"] if p["version"]==version)
        items=[i for i in d["items"] if i["proposal"]==p["id"]]
        assert p["state"]=="approved" and len(items)==1 and items[0]["id"]==props["item"]
        f=items[0]["fields"];assert f["date"]==props["date"] and len(f["checks"])==props["checks"]
        assert p["facts"]["source_date"]==props["source_date"]
    assert any(c["proposal"]==saved["question"] for c in d["chat"])

def main():
    login()
    if "--restart" in sys.argv:
        start=g1.call("/api/v1/assistant/state")
        assert not start["connected"]
        if not start["paused"]:g1.call("/api/v1/assistant/pause",{})
        try:
            verify(json.loads(record.read_text()))
            assert not any(edge["kind"]=="similar" for edge in g1.call("/api/v1/map/relations")["edges"])
        finally:
            if not start["paused"]:g1.call("/api/v1/assistant/resume",{})
        assert g1.call("/api/v1/assistant/state")["dispatches"]==start["dispatches"]
        verify(json.loads(record.read_text()));print("approved items, dates, checklists and chat survived restart");return
    start=g1.call("/api/v1/assistant/state");assert not start["connected"]
    v1=upload("합성 실습 과제","마감 미기재\n- 장비 확인\n- 실습 수행\n- 결과 기록")
    v2=upload("합성 제출 과제","제출 마감 2026-12-04")
    for _ in range(80):
        d=read();cases={p["version"]:p for p in d["proposals"] if p["version"] in (v1,v2)}
        if len(cases)==2:break
        time.sleep(.35)
    assert len(cases)==2 and all(p["origin"]=="문서 처리" for p in cases.values())
    saved={"cases":{},"question":cases[v2]["id"]}
    for v,p in cases.items():
        path="/proposals/"+p["id"]+"/";rev=p["revision"]
        for action in ["hold","reject","revisit"]:
            post(path+action,revision=rev);rev+=1
            assert not any(i["proposal"]==p["id"] for i in read()["items"])
        fields=dict(p["draft"])
        if v==v2:
            assert post("/chat",version=v,domain="과제",question="근거를 확인해 주세요")["proposal"]==p["id"]
            fields["date"]="2026-12-05"
        original=key()
        def approve(k):return post(path+"approve",revision=rev,fields=fields,key=k)["item"]
        with ThreadPoolExecutor(2) as pool:ids=list(pool.map(approve,[original,key()]))
        assert len(set(ids+[approve(original)]))==1
        saved["cases"][v]=dict(item=ids[0],date=None if v==v1 else "2026-12-05",source_date=p["facts"]["source_date"],checks=3 if v==v1 else 0)
    verify(saved)
    event=dict(title="합성 회의",domain="업무",kind="event",date="2031-04-17",start="10:00",end="10:30")
    conflict("/items",400,key=key(),fields=dict(event,end="09:30"))
    k=key();a=post("/items",key=k,fields=event)["item"];assert post("/items",key=k,fields=event)["item"]==a
    k=key();other=dict(event,title="합성 겹침");hit=conflict("/items",409,key=k,fields=other)
    b=post("/items",key=k,fields=other,overlap_confirmation=hit["confirmation"])["item"]
    post("/items/"+a+"/edit",revision=1,fields=dict(title="수정",domain="업무",kind="task",date=None,done=True,checks=[dict(text="확인",done=True)]))
    updated=next(i for i in read()["items"] if i["id"]==a);assert updated["fields"]["done"] and updated["fields"]["checks"][0]["done"] and not updated["fields"]["date"]
    post("/items/"+a+"/remove",revision=2);post("/items/"+b+"/remove",revision=1)
    assert g1.call("/api/v1/assistant/state")["dispatches"]==start["dispatches"]
    record.write_text(json.dumps(saved));print("T08–10 proactive source, hold/reject/revisit, 2 concurrent approvals + retry, corrected date, undated checks, manual overlap/edit/remove passed")
if __name__=="__main__":main()
