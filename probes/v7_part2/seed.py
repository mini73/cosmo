"""Run only in the tmpfs-backed v7 part 2 product container."""
import json
import os
from uuid import uuid4
from psycopg.types.json import Jsonb
from app import db, planner

if not os.environ.get("TRIAL_PORT") or not os.path.ismount("/state"):
    raise SystemExit("Requires the disposable Compose project")

with db.connect() as c:
    out = {}
    for tag in ("old", "file", "other"):
        doc = out["doc"] if tag=="file" else str(uuid4())
        v = str(uuid4())
        out[tag] = v
        if tag!="file":
            c.execute("INSERT INTO document VALUES (%s)", (doc,))
        if tag=="old": out["doc"]=doc
        if tag=="other": out["otherdoc"]=doc
        status = "partial" if tag=="other" else "ready"
        c.execute("""INSERT INTO original_version(id,document_id,sha,name,size,created)
            VALUES(%s,%s,%s,'동명.pdf',123,now()-%s*interval '1 day')""", (v,doc,v,int(tag=="old")))
        c.execute("INSERT INTO extract_job(id,version,status,generation) VALUES(%s,%s,%s,7)", (uuid4(),v,status))
        blocks=[{"anchor":{"page":1},"text":"실습 과제 "+tag},
                {"anchor":{"page":1},"text":"cosmoprobe"+tag},
                {"anchor":{"page":2},"text":"발표 자료 제출은 12월 4일까지."}]
        c.execute("INSERT INTO extraction VALUES(%s,7,%s)",(v,Jsonb(dict(format="pdf",status=status,blocks=blocks))))
        if tag=="file":
            c.execute("INSERT INTO annotations VALUES(%s,1,%s)",(v,Jsonb(dict(classification=["시험분류","추가분류"],topics=["묶음1","묶음2"],summary="저장된 합성 요약"))))
        if tag!="old":
            c.execute("INSERT INTO planner_source(version,allowed) VALUES(%s,true)",(v,))
            planner.discover(c,v,"동명")
            if tag=="other":
                c.execute("UPDATE proposal SET facts=jsonb_set(facts,'{dates,0,block}','99') WHERE version=%s",(v,))
        out[tag+"_date"]=c.execute("SELECT created FROM original_version WHERE id=%s",(v,)).fetchone()[0].isoformat()
    removed=str(uuid4())
    c.execute("""INSERT INTO original_version(id,document_id,sha,name,size,created,trashed_at)
        VALUES(%s,%s,%s,'동명.pdf',12,now()-interval '2 days',now())""",(removed,out["doc"],removed))
    out["removed"]=removed
    link=str(uuid4())
    out["link"]=link
    url="https://example.invalid/"+link
    c.execute("INSERT INTO collected_link(id,url,normalized) VALUES(%s,%s,%s)",(link,url,url))
    rev,dt=c.execute("""INSERT INTO link_attempt(link,raw,title,paragraphs) VALUES(%s,%s,'합성 사본',%s) RETURNING id,created""",
        (link,b"local synthetic snapshot",Jsonb(["cosmoprobefile"]))).fetchone()
    out.update(rev=rev,link_date=dt.isoformat(),url=url)
print(json.dumps(out))
