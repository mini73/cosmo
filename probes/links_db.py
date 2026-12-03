"""Isolated synthetic transport + real PostgreSQL; never reaches the public Internet."""
from contextlib import contextmanager
from uuid import uuid4
from flask import Flask
from psycopg import sql
from app.db import connect
from app.link_store import register_links

schema=sql.Identifier("link_"+uuid4().hex)
@contextmanager
def isolated():
    with connect() as db:
        db.execute(sql.SQL("SET LOCAL search_path TO {}").format(schema))
        yield db

with connect() as db: db.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
try:
    with isolated() as db:
        for name in ("collected_link","link_attempt","link_note"):
            i=sql.Identifier(name)
            db.execute(sql.SQL("CREATE TABLE {} (LIKE public.{} INCLUDING ALL)").format(i,i))
    outcomes=iter((None,(b"<title>A</title><p>B</p>","A",["B"])))
    def fetch(url):
        assert url=="https://source.example/p?q=1"
        result=next(outcomes)
        if result is None: raise OSError("synthetic offline")
        return result
    app=Flask(__name__)
    register_links(app,lambda:None,isolated,fetch)
    client=app.test_client()
    result=client.post("/api/v1/links",json={"url":"HTTPS://source.example/p?q=1#anchor"}).json
    assert result["state"]=="링크 전용" and not result["paragraphs"]
    endpoint="/api/v1/links/"+result["id"]
    assert client.post(endpoint+"/notes",json={"text":"합성 보충"}).status_code==201
    result=client.post(endpoint+"/retry",json={}).json
    assert result["paragraphs"]==["B"]
    response=client.get(endpoint+"/copies/"+str(result["revision"]))
    assert response.data==b"<title>A</title><p>B</p>" and "attachment" in response.headers["Content-Disposition"]
    with isolated() as db:
        assert db.execute("SELECT url FROM collected_link").fetchone()[0].endswith("#anchor")
        assert db.execute("SELECT count(*) FROM link_attempt").fetchone()[0]==2
        assert db.execute("SELECT body FROM link_note").fetchone()[0]=="합성 보충"
    print("offline, supplemental text, retry, immutable snapshot, original URL and capture time passed")
finally:
    with connect() as db: db.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(schema))
