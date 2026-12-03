"""Synthetic PostgreSQL acceptance checks. Run only through this part's Compose harness."""
import os
from datetime import date, datetime
from threading import Event, Thread
from unittest.mock import patch
from uuid import uuid4
from psycopg.types.json import Jsonb
from app import db, home, web
from app.bootstrap import issue_code
from app.planner_rules import validated_item
from app.semantic import MODEL

assert os.environ.get("TRIAL_PORT") and os.path.ismount("/state")
web.HOST="127.0.0.1:"+os.environ["TRIAL_PORT"]
origin="http://"+web.HOST
app=web.create_app(planner_today=lambda:date(2026,12,4))
client=app.test_client()
overview="/api/v1/home/overview"
def get(path):
    return client.get(path,base_url=origin)
def post(path,data,csrf=""):
    return client.post(path,json=data,base_url=origin,headers={"Origin":origin,"X-CSRF-Token":csrf})
assert get(overview).status_code==get("/api/v1/navigation").status_code==401
password=os.environ["TRIAL_OWNER_PASSWORD"]
assert post("/setup",dict(code=issue_code(),password=password)).status_code==200
csrf=post("/login",dict(password=password)).json["csrf"]
def cards():
    result=get(overview)
    assert result.status_code==200 and not result.json["errors"],result.json
    assert b"PRIVATE" not in result.data and csrf.encode() not in result.data
    return result.json["cards"]
empty=cards()
assert empty["relations"]==0 and empty["pending"]["total"]==0 and empty["space"]=={"groups":{},"top":[]}
def document(c,document_id,title,stamp):
    version=uuid4()
    c.execute("INSERT INTO original_version(id,document_id,sha,name,size,created) VALUES(%s,%s,%s,%s,7,%s)",(version,document_id,str(version),title,stamp))
    blocks=[dict(text="PRIVATE not exported",anchor=dict(page=1)),dict(text="PRIVATE preface",anchor=dict(page=1)),
            dict(text="PRIVATE evidence",anchor=dict(page=2))]
    c.execute("INSERT INTO extraction VALUES(%s,3,%s)",(version,Jsonb(dict(format="pdf",blocks=blocks,status="ready"))))
    c.execute("INSERT INTO planner_source(version,allowed,last_generation) VALUES(%s,true,3)",(version,))
    return version
def fields(title,kind="task",day=None,start=None,end=None,domain="개인",done=False):
    return validated_item(dict(title=title,kind=kind,date=day,start=start,end=end,domain=domain,done=done))
def proposal(c,v,state,f,block=3):
    pid=uuid4()
    facts=dict(evidence=[dict(block=block,quote="PRIVATE evidence")],dates=[],reason="PRIVATE")
    c.execute("INSERT INTO proposal(id,version,generation,fingerprint,origin,facts,draft,state) VALUES(%s,%s,3,%s,'fixture',%s,%s,%s)",
              (pid,v,str(pid),Jsonb(facts),Jsonb(f),state))
    return pid
def item(c,f,p=None):
    i=uuid4();c.execute("INSERT INTO planner_item(id,proposal,fields) VALUES(%s,%s,%s)",(i,p,Jsonb(f)));return str(i)
d1,d2,link=uuid4(),uuid4(),uuid4()
with db.connect() as c:
    c.execute("INSERT INTO document VALUES(%s),(%s)",(d1,d2))
    old=document(c,d1,"이전.pdf","2026-11-29 23:59:59+09")
    a=document(c,d1,"자료 A.pdf","2026-12-01 00:00+09")
    b=document(c,d2,"자료 B.pdf","2026-11-30 00:00+09")
    c.execute("INSERT INTO collected_link(id,url,normalized,created) VALUES(%s,'https://example.invalid','https://example.invalid','2026-12-02')",(link,))
with db.connect() as c:
    for stamp,expected in [("2026-12-06 23:59:59+09",2),("2026-12-07 00:00:00+09",1)]:
        c.execute("UPDATE collected_link SET created=%s WHERE id=%s",(stamp,link))
        assert home.collection_counts(c,date(2026,12,4))["added"]==expected
    c.rollback()
assert cards()["collection"]==dict(total=3,added=2,by_day=[1,0,1,0,0,0,0])
assert cards()["space"]==dict(groups={"미분류":3},top=[]) and cards()["relations"] is None
with db.connect() as c:
    c.execute("UPDATE collected_link SET trashed_at=now() WHERE id=%s",(link,))
    c.execute("UPDATE original_version SET trashed_at=now() WHERE document_id=%s",(d1,))
assert cards()["collection"]==dict(total=1,added=1,by_day=[1,0,0,0,0,0,0])
with db.connect() as c:
    c.execute("UPDATE collected_link SET trashed_at=NULL WHERE id=%s",(link,))
    c.execute("UPDATE original_version SET trashed_at=NULL WHERE document_id=%s",(d1,))
    for v in (a,b):
        c.execute("INSERT INTO annotations VALUES(%s,1,%s)",(v,Jsonb(dict(classification=["학교","연구"],topics=["셋1","셋2"]))))
    # A fixed unit vector exercises the real map SQL; the CPU model was tested in part 2.
    vector="["+("0,"*383)+"1]"
    c.execute("INSERT INTO passage_vector(epoch,model,embedding) SELECT epoch,%s,%s::vector FROM search_passage",(MODEL,vector))
    orthogonal="[1,"+("0,"*382)+"0]"
    c.execute("UPDATE passage_vector SET embedding=%s::vector FROM search_passage p WHERE p.epoch=passage_vector.epoch AND p.source=%s",(orthogonal,b))
assert get("/api/v1/map/relations").status_code==200
assert cards()["relations"]==0
with db.connect() as c:
    c.execute("UPDATE passage_vector SET embedding=%s::vector",(vector,))
assert get("/api/v1/map/relations").status_code==200
assert cards()["relations"]==1  # symmetric similar edges
with db.connect() as c:
    c.execute("INSERT INTO map_edge VALUES(%s,%s,'membership',%s,%s,3,1,'group','fixture','fixture')",(d1,d2,a,b))
    for source,target,sv,tv,g,n in [(d1,d2,a,b,3,1),(d1,d2,a,b,3,2),(d2,d1,b,a,3,1),(d2,d1,b,a,2,1),(d1,d2,old,b,3,1)]:
        c.execute("INSERT INTO map_edge VALUES(%s,%s,'reference',%s,%s,%s,%s,'PRIVATE proof','fixture','ref-1')",(source,target,sv,tv,g,n))
assert cards()["relations"]==3
with db.connect() as c:
    c.execute("UPDATE original_version SET trashed_at=now() WHERE id=%s",(b,))
assert cards()["relations"]==0
with db.connect() as c:
    c.execute("UPDATE original_version SET trashed_at=NULL WHERE id=%s",(b,))
    task=fields("출처 있는 미정");item(c,task,proposal(c,a,"approved",task))
    task=fields("근거 손실");item(c,task,proposal(c,b,"approved",task,99))
    item(c,fields("직접 미정"))
    for title,kind,day,start,end,done in [
        ("오전 일정","event","2026-12-04","08:00","08:30",False),("오늘 할 일","task","2026-12-04",None,None,False),
        ("시각 없는 마감","deadline","2026-12-04",None,None,False),("지난 마감","deadline","2026-12-03",None,None,False),
        ("완료 마감","deadline","2026-12-04","07:00","07:30",True)]:
        item(c,fields(title,kind,day,start,end,done=done))
    tied=[]
    for title in ["오전 마감 A","오전 마감 B"]:
        f=fields(title,"deadline","2026-12-04","09:30","10:00")
        tied.append((item(c,f,proposal(c,a,"approved",f)),title))
    draft=fields("대기 업무","task","2026-12-04",domain="업무")
    pid=proposal(c,a,"discovered",draft)
    proposal(c,b,"discovered",fields("대기 공부",domain="공부"))
    proposal(c,a,"held",fields("보류 자료"));proposal(c,a,"rejected",fields("거절 자료"))
assert cards()["collection"]==dict(total=3,added=2,by_day=[1,0,1,0,0,0,0])
assert cards()["space"]==dict(groups={"학교":2,"연구":2,"미분류":1},top=["연구","학교"])
assert cards()["deadline"][0]["title"]==min(tied)[1]
ref=cards()["deadline"][0]["references"][0]
assert ref==dict(title="자료 A.pdf",version=str(a),generation=3,block=3,page=2)
assert [i["title"] for i in cards()["today"]][:3]==["오전 일정",*[t for _,t in sorted(tied)]]
assert len(cards()["today"])==5
with db.connect() as c:
    for utc,expected in [("2026-12-04T14:59:59+00:00",5),("2026-12-04T15:00:00+00:00",0)]:
        assert len(home.items(c,"today",home.korean_day(datetime.fromisoformat(utc))))==expected
undated={i["title"]:i for i in cards()["undated"]}
assert undated["출처 있는 미정"]["references"]==[ref] and undated["근거 손실"]["references"]==[]
assert not undated["직접 미정"]["from_proposal"]
assert cards()["pending"]["domains"]=={"공부":1,"업무":1}
# Pause the read between pending titles and confirmed items; commit a genuine approval in another connection.
entered,resume=Event(),Event()
original_items=home.items
observed={}
def interleave(*args):
    if args[1]=="deadline":
        entered.set();assert resume.wait(8)
    return original_items(*args)
def read_snapshot():
    other=app.test_client()
    other.set_cookie("gyeol_session",client.get_cookie("gyeol_session",domain="127.0.0.1").value,domain="127.0.0.1")
    observed.update(other.get(overview,base_url=origin).json["cards"])
with patch.object(home,"items",interleave):
    thread=Thread(target=read_snapshot);thread.start()
    try:
        assert entered.wait(8)
        body=dict(key=str(uuid4()),revision=1,fields=draft)
        path=f"/api/v1/planner/proposals/{pid}/approve"
        assert post(path,body,csrf).status_code==201
        assert post(path,body,csrf).status_code==200
    finally: resume.set();thread.join(9)
assert observed["pending"]["total"]==2 and len(observed["today"])==5
after=cards();assert after["pending"]["total"]==1 and len(after["today"])==6
assert get("/api/v1/navigation").json==dict(pending=1,lens="blocked")
for paused,wait,label in [(False,"시험 대기","waiting"),(True,"","paused"),(False,"","blocked")]:
    with db.connect() as c:
        c.execute("UPDATE assistant_settings SET paused=%s,wait_reason=%s WHERE id=1",(paused,wait))
    assert get("/api/v1/navigation").json==dict(pending=1,lens=label)
def snapshot():
    with db.connect() as c:
        return [c.execute(f"SELECT count(*),max(xmin::text::bigint) FROM {table}").fetchone()
                for table in ("map_edge","map_relation_snapshot","planner_item","planner_approval","proposal","owner")]
before=snapshot()
assert cards()["relations"]==3
get("/api/v1/navigation")
assert snapshot()==before
with patch.object(home,"relation_count",lambda c,docs:c.execute("SELECT 1/0")):
    partial=get(overview).json
    assert partial["errors"]==["relations"] and "relations" not in partial["cards"] and partial["cards"]["space"]==after["space"]
with db.connect() as c:
    # Leave the browser a collection whose whole-map result has yet to be recorded.
    c.execute("DELETE FROM map_relation_snapshot")
print("PASS Korean week boundary, visibility, distinct map edges, categories, item order, verified references, snapshot across approval, partial SQL failure and zero writes")

# Store a two-document summary through the product use case for the browser trial.
from app.assistant_api import ask

class SummaryFixture:
    model = "synthetic-summary"

    def included_only(self):
        return True

    def generate(self, purpose, question, sources):
        assert purpose == "summary" and len(sources) == 2
        return dict(status="supported", text="합성 자료 두 곳을 확인했습니다.", citations=[
            dict(version=s["version"], generation=s["generation"], block=s["block"], quote=s["text"])
            for s in sources])

with db.connect() as c:
    for version in (a,b):
        for material in ("text","question"):
            c.execute("INSERT INTO ai_permission VALUES(%s,3,'summary',%s,false,true)", (version,material))
summary,code = ask(db.connect, dict(question="두 자료의 근거", sources=[
    dict(version=str(a), generation=3, blocks=[3]), dict(version=str(b), generation=3, blocks=[2])]),
    "summary", SummaryFixture())
assert code == 201 and summary["answer"]["blocks_read"] == 2
