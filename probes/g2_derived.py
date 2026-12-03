"""Synthetic DB-only integration. Run inside the dedicated gyeol-part2-test app."""
from uuid import uuid4
from flask import Flask
from app.assistant_api import ask,register_assistant
from app.answer_history import register_history
from app.db import connect
from app.originals import Originals
from app.search_api import search

class Fixture:
    model="synthetic-g2-derived"
    def included_only(self):return True
    def generate(self,purpose,question,sources):
        s=sources[0]
        return {"status":"supported","text":s["text"],"citations":[dict(version=s["version"],generation=s["generation"],block=s["block"],quote=s["text"])]}

with connect() as db:
    v,g=db.execute("""SELECT v.id,e.generation FROM original_version v JOIN extraction e ON e.version=v.id
        WHERE v.name='U003 lab.txt' AND v.sha=%s ORDER BY e.generation DESC LIMIT 1""",
        (__import__("hashlib").sha256("WPA2 실습 안내. 마감 미기재.".encode()).hexdigest(),)).fetchone()
app=Flask(__name__)
register_assistant(app,lambda:None,connect)
register_history(app,lambda:None,connect,Originals("/state/originals"))
client=app.test_client()
grant=dict(version=str(v),generation=g,purpose="ask",background=False,allowed=True)
try:
    for material in ("text","question"): assert client.post("/api/v1/assistant/permission",json=dict(grant,material=material)).status_code==200
    marker="G2-generated-"+uuid4().hex
    with app.app_context():
        record,status=ask(connect,dict(question=marker,sources=[dict(version=str(v),generation=g)]),"ask",Fixture())
        assert status==201
    saved=client.post("/api/v1/assistant/history/"+record["id"]+"/save",json={"format":"table"})
    assert saved.status_code==201,saved.status_code
    import time
    with app.app_context():
        for _ in range(40):
            derived=search(connect,{"q":"AI 정리문.md","derived":"1"})["results"]
            if any(r["source"]==saved.json["version"] for r in derived):break
            time.sleep(.25)
        else:raise AssertionError("generated source not searchable")
        assert all(r["source"]!=saved.json["version"] for r in search(connect,{"q":"AI 정리문.md"})["results"])
finally:
    for material in ("text","question"):
        client.post("/api/v1/assistant/permission",json=dict(grant,material=material,allowed=False))
if record:
    history=client.get("/api/v1/assistant/history").json["records"]
    assert next(r for r in history if r["id"]==record["id"])["answer"] is None
    assert client.post("/api/v1/assistant/history/"+record["id"]+"/save",json={"format":"table"}).status_code==403
print("synthetic answer saved as new original, default exclusion, explicit inclusion, masked revoked history passed")
