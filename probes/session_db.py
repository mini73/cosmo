"""Use only a fresh, private schema inside the integration postgres instance."""
from contextlib import contextmanager
from uuid import uuid4
import secrets
from psycopg import sql
from app import db as storage
from app.bootstrap import digest
from app.web import create_app, HOST

schema = sql.Identifier("probe_" + uuid4().hex)
@contextmanager
def isolated():
    with storage.connect() as conn:
        conn.execute(sql.SQL("SET LOCAL search_path TO {}").format(schema))
        yield conn

def test_session():
    with isolated() as db:
        db.execute("CREATE TABLE owner (LIKE public.owner INCLUDING ALL)")
        db.execute("INSERT INTO owner(id, setup_hash, expires) VALUES(1,%s,now()-interval '1 second')",(digest("synthetic"),))
    client = create_app(database=isolated,inspect_state=lambda:dict(volume=True,space=True,schema=True,worker=True,parser=False,index=False)).test_client()
    base = "http://" + HOST
    def post(path, data, expected):
        res = client.post(path,json=data,base_url=base,headers={"Origin":base})
        assert res.status_code==expected,(path,res.status_code)
        return res
    pw = secrets.token_hex(16)
    setup = {"code":"synthetic","password":pw}
    post("/setup",setup,403)
    with isolated() as db: db.execute("UPDATE owner SET expires=now()+interval '1 minute', failures=0")
    for _ in range(5): post("/setup",{**setup,"code":"wrong"},403)
    post("/setup",setup,403)
    with isolated() as db: db.execute("UPDATE owner SET blocked_until=now()-interval '1 second'")
    post("/setup",setup,200)
    first=post("/login",{"password":pw},200)
    first_cookie=first.headers["Set-Cookie"].split(";")[0]
    assert "HttpOnly" in first.headers["Set-Cookie"] and "SameSite=Strict" in first.headers["Set-Cookie"]
    post("/login",{"password":pw},200)
    stale=client.application.test_client(use_cookies=False)
    assert stale.get("/api/v1/status",base_url=base,headers={"Cookie":first_cookie}).status_code==401
    assert client.get("/api/v1/status",base_url="http://example.invalid").status_code==403
    with isolated() as db: db.execute("UPDATE owner SET last_seen=now()-interval '16 minutes'")
    assert client.get("/api/v1/status",base_url=base).status_code==401

with storage.connect() as db: db.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
try: test_session()
finally:
    with storage.connect() as db: db.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(schema))
print("expiry, attempt limit, cookie rotation, invalid Host and idle timeout passed")
