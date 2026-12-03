"""Real PostgreSQL with isolated schema; synthetic sender only."""
from contextlib import contextmanager
from uuid import uuid4
from flask import Flask
from werkzeug.exceptions import HTTPException
from psycopg import sql
from psycopg.types.json import Jsonb
from app.db import connect
from app.assistant_api import ask,QuotaLimit

schema=sql.Identifier("test_"+uuid4().hex)
@contextmanager
def isolated():
    with connect() as db:
        db.execute(sql.SQL("SET LOCAL search_path TO {}").format(schema))
        yield db

class Sender:
    model="synthetic-recorder"
    def __init__(self):self.calls=0;self.behavior="good"
    def included_only(self):return True
    def generate(self,purpose,q,sources,*,classification_candidates=None):
        self.calls+=1
        if self.behavior=="conflict":
            return dict(status="conflict",text="두 근거를 함께 확인해야 합니다.",citations=[
                dict(version=s["version"],generation=s["generation"],block=s["block"],quote=s["text"]) for s in sources[:2]])
        if self.behavior=="unanswered":return dict(status="unanswered")
        if self.behavior=="quota":raise QuotaLimit()
        if self.behavior=="late":
            with isolated() as db:
                db.execute("UPDATE assistant_settings SET paused=true,policy_revision=policy_revision+1")
                db.execute("UPDATE ai_run SET status='cancelled' WHERE status='running'")
        s=sources[0]
        citation={k:s[k] for k in ("version","generation","block")}
        citation["quote"]=s["text"]
        if self.behavior=="false":citation["version"]=str(uuid4())
        return dict(status="supported",text=s["text"],citations=[citation],labels=["강의","제외항목","새 분류","신규"])

def check():
    source=uuid4();doc=uuid4();sender=Sender()
    with isolated() as db:
        for tbl in ("original_version","annotations","extraction","assistant_settings","ai_permission","ai_record","ai_run","tag_alias","classification_rule","suggested_label","derived_source"):
            name=sql.Identifier(tbl)
            db.execute(sql.SQL("CREATE TABLE {} (LIKE public.{} INCLUDING ALL)").format(name,name))
        db.execute("INSERT INTO assistant_settings(id) VALUES(1)")
        db.execute("INSERT INTO original_version(id,document_id,sha,name,size) VALUES(%s,%s,'synthetic','U003',0)",(source,doc))
        db.execute("INSERT INTO extraction VALUES(%s,1,%s)",(source,Jsonb({"blocks":[{"text":"마감 미기재","anchor":{"line":1}}],"omissions":["부분 추출"]})))
        db.execute("INSERT INTO annotations VALUES(%s,1,%s)",(source,Jsonb({"classification":["수업"],"excluded":["제외항목"]})))
    payload=dict(question="마감은?",sources=[dict(version=str(source),generation=1)])
    def run(purpose="ask",**extra):return ask(isolated,dict(payload,**extra),purpose,sender)
    def reject(status,call):
        try: call()
        except HTTPException as err: assert err.code==status,(err.code,status)
        else: raise AssertionError("denial expected")
    reject(403,run)
    assert sender.calls==0
    with isolated() as db:
        for purpose in ("ask","summary","classify"):
            for material in ("text","question"):
                db.execute("INSERT INTO ai_permission VALUES(%s,1,%s,%s,false,true)",(source,purpose,material))
    reject(403,lambda:run(background=True))
    sender.behavior="false";reject(422,lambda:run(question="잘못된 인용 시험"))
    assert run(question="잘못된 인용 시험")[1]==409
    sender.behavior="good";answer,status=run();assert status==201
    assert run()[0]["cached"]
    assert run("summary")[0]["answer"]["omissions"]==["부분 추출"]
    with isolated() as db:
        db.execute("INSERT INTO tag_alias VALUES ('강의','수업'),('새 분류','신규')")
    run("classify")
    with isolated() as db:
        assert db.execute("SELECT label,reason FROM suggested_label").fetchall()==[("신규","마감 미기재")]
        assert db.execute("SELECT fields FROM annotations WHERE version=%s",(source,)).fetchone()[0]["classification"]==["수업"]
    sender.behavior="unanswered"
    for i in range(10):
        empty,status=run(question=f"미등록 코드 Z-{i:03}의 장소는?")
        assert status==201 and empty["answer"]["parts"][0]["citations"]==[]
    sender.behavior="good"
    with isolated() as db:
        blocks=[{"text":"합성 조건 "+str(n),"anchor":{"line":n+1}} for n in range(65)]
        db.execute("INSERT INTO extraction VALUES(%s,2,%s)",(source,Jsonb({"blocks":blocks})))
        for material in ("text","question"):
            db.execute("INSERT INTO ai_permission VALUES(%s,2,'summary',%s,false,true)",(source,material))
    result,status=run("summary",sources=[dict(version=str(source),generation=2)])
    assert result["answer"]["blocks_read"]==65 and len(result["answer"]["sections"])==3
    result,status=run("summary",sources=[dict(version=str(source),generation=2,blocks=[2,4])])
    assert result["answer"]["blocks_read"]==2
    sender.behavior="conflict"
    reject(422,lambda:run("summary",question="단일 근거 충돌",sources=[dict(version=str(source),generation=2,blocks=[1])]))
    two,status=run("summary",question="복수 근거 충돌",sources=[dict(version=str(source),generation=2,blocks=[1,2])])
    assert two["answer"]["parts"][0]["status"]=="conflict"
    # Two distinct documents. Only the second has a deadline. Check the actual
    # document version, extraction generation and block in each persisted citation.
    other = uuid4()
    with isolated() as db:
        db.execute("INSERT INTO original_version(id,document_id,sha,name,size) VALUES(%s,%s,'synthetic-2','U004',0)",
                   (other,uuid4()))
        db.execute("INSERT INTO extraction VALUES(%s,3,%s)",(other,Jsonb({"blocks":[
            {"text":"다른 과제 마감 12월 4일","anchor":{"page":7}}]})))
        for purpose in ("summary", "ask"):
            for material in ("text","question"):
                db.execute("INSERT INTO ai_permission VALUES(%s,3,%s,%s,false,true)",(other,purpose,material))
    pair = [dict(version=str(source),generation=1),dict(version=str(other),generation=3)]
    multi,status = run("summary",question="두 자료의 마감 근거",sources=pair)
    assert status==201 and multi["answer"]["blocks_read"]==2 and multi["answer"]["omissions"]==["부분 추출"]
    with isolated() as db:
        saved=db.execute("SELECT answer FROM ai_record WHERE id=%s",(multi["id"],)).fetchone()[0]
    cites=saved["parts"][0]["citations"]
    assert [(c["version"],c["generation"],c["block"],c["quote"]) for c in cites]==[
        (str(source),1,1,"마감 미기재"),(str(other),3,1,"다른 과제 마감 12월 4일")]
    for c in cites:
        with isolated() as db:
            extracted=db.execute("SELECT result FROM extraction WHERE version=%s AND generation=%s",
                                 (c["version"],c["generation"])).fetchone()[0]["blocks"][c["block"]-1]
        assert extracted["text"]==c["quote"]
        if c["version"]==str(other):
            assert extracted["anchor"]=={"page":7}
    sender.behavior="unanswered"
    empty,status=run(question="첫 번째 과제의 마감은?",sources=pair)
    assert status==201 and empty["answer"]["parts"][0]["status"]=="unanswered"
    assert "12월" not in empty["answer"]["parts"][0]["text"]
    sender.behavior="late"
    reject(409,lambda:run(question="정지 후 응답"))
    with isolated() as db:
        assert not db.execute("SELECT 1 FROM ai_record WHERE question='정지 후 응답'").fetchone()
        db.execute("UPDATE assistant_settings SET paused=false,policy_revision=policy_revision+1")
    sender.behavior="quota"
    assert run(question="한도 시험")[1]==429
    count=sender.calls;assert run()[1]==409 and sender.calls==count
    with isolated() as db:
        db.execute("UPDATE assistant_settings SET wait_reason='',policy_revision=policy_revision+1")
        db.execute("UPDATE ai_permission SET allowed=false")
    reject(403,run);assert sender.calls==count
    print("synthetic sender: permission, separate background grant, invalid citation, immutable cache, partial summary, fixed labels, quota, revocation passed")

with connect() as db: db.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
try:
    with Flask(__name__).app_context():check()
finally:
    with connect() as db: db.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(schema))
