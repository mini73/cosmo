"""Run only against the synthetic part-2 Compose DB, in a private schema."""
import hashlib
import tempfile
from app.originals import Originals
from uuid import uuid4
from contextlib import contextmanager
from psycopg import sql
from app.db import connect
from app.web import create_app, HOST
from app.bootstrap import digest

schema = sql.Identifier("test_" + uuid4().hex)
@contextmanager
def isolated():
    with connect() as db:
        db.execute(sql.SQL("SET LOCAL search_path TO {}").format(schema))
        yield db

with connect() as db:
    db.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
try:
    with isolated() as db:
        for table in ("owner", "intake_batch", "document", "original_version", "capture", "extract_job", "original_check"):
            ident = sql.Identifier(table)
            db.execute(sql.SQL("CREATE TABLE {} (LIKE public.{} INCLUDING ALL)").format(ident, ident))
        db.execute("INSERT INTO owner(id,session_hash,last_seen) VALUES(1,%s,now())",(digest("synthetic"),))
    directory = tempfile.TemporaryDirectory()
    client = create_app(database=isolated, originals=Originals(directory.name)).test_client()
    base = "http://" + HOST
    headers = {"Origin":base,"X-CSRF-Token":digest("csrf/synthetic")}
    data = {"key":"batch","files":[dict(key="file",name="test.txt",size=3,sha256=hashlib.sha256(b"abc").hexdigest())]}
    def post():
        return client.post("/api/v1/batches",json=data,base_url=base,headers=headers).status_code
    assert post()==401
    client.set_cookie("gyeol_session","synthetic",domain="127.0.0.1")
    assert post()==201
    assert post()==200
    data["files"][0]["size"]=5
    assert post()==409
    with isolated() as db:
        assert db.execute("SELECT count(*) FROM intake_batch").fetchone()==(1,)
    path = "/api/v1/batches/batch/files/file"
    def upload(raw):
        return client.post(path, data=raw, base_url=base, headers=headers, content_type="application/octet-stream")
    assert upload(b"bad").status_code == 422
    response = upload(b"abc")
    assert response.status_code == 201
    version = response.json["version"]
    assert upload(b"abc").json["version"] == version
    downloaded = client.get("/api/v1/originals/"+version,base_url=base)
    assert downloaded.data == b"abc"
    downloaded.close()
    with isolated() as db:
        for table in ("original_version","capture","extract_job"):
            assert db.execute(sql.SQL("SELECT count(*) FROM {}").format(sql.Identifier(table))).fetchone()==(1,)
    data = {"key":"repeat","files":[dict(key="file",name="copy.txt",size=3,sha256=hashlib.sha256(b"abc").hexdigest())]}
    assert post() == 201
    path = "/api/v1/batches/repeat/files/file"
    assert upload(b"abc").json["version"] == version
    with isolated() as db:
        assert db.execute("SELECT count(*) FROM capture").fetchone() == (2,)
        assert db.execute("SELECT count(*) FROM document").fetchone() == (1,)
    new_item = dict(key="v2",name="test.txt",size=3,sha256=hashlib.sha256(b"def").hexdigest(),previous=version)
    data = {"key":"revision","files":[new_item]}
    assert post() == 201
    path = "/api/v1/batches/revision/files/v2"
    second = upload(b"def")
    assert second.status_code == 201 and second.json["version"] != version
    with isolated() as db:
        assert db.execute("SELECT count(DISTINCT document_id),count(*) FROM original_version").fetchone()==(1,2)
    cancel=client.post("/api/v1/extractions/"+second.json["version"]+"/cancel",json={"original":"trash"},
                       base_url=base,headers=headers)
    assert cancel.status_code==200
    with isolated() as db:
        assert db.execute("SELECT trashed_at IS NOT NULL FROM original_version WHERE id=%s",(second.json["version"],)).fetchone()==(True,)
    from app.reconcile import reconcile
    store = Originals(directory.name)
    with isolated() as db:
        db.execute("ALTER TABLE capture ADD CHECK (file_key <> 'rejected')")
    raw = b"synthetic before commit"
    newsha = hashlib.sha256(raw).hexdigest()
    data = {"key":"interrupted","files":[dict(key="rejected",name="fixture",size=len(raw),sha256=newsha)]}
    assert post() == 201
    path = "/api/v1/batches/interrupted/files/rejected"
    assert upload(raw).status_code == 503
    reconcile(isolated,store)
    with isolated() as db:
        assert db.execute("SELECT state FROM original_check WHERE sha=%s",(newsha,)).fetchone()==("orphan",)
        assert db.execute("SELECT count(*) FROM original_version").fetchone()==(2,)
    store.path(hashlib.sha256(b"abc").hexdigest()).write_bytes(b"synthetic corruption")
    reconcile(isolated,store)
    assert client.get("/api/v1/originals/"+version,base_url=base).status_code == 503
    from unittest.mock import patch
    from concurrent.futures import ThreadPoolExecutor
    raw=b"parallel"
    item=dict(key="unique",name="parallel.txt",size=len(raw),sha256=hashlib.sha256(raw).hexdigest())
    data={"key":"concurrent","files":[item]}
    assert post()==201
    path="/api/v1/batches/concurrent/files/unique"
    with patch.object(Originals,"publish",side_effect=OSError(28,"synthetic disk full")):
        assert upload(raw).status_code==507
    def simultaneous(_):
        other=client.application.test_client()
        other.set_cookie("gyeol_session","synthetic",domain="127.0.0.1")
        return other.post(path,base_url=base,headers=headers,data=raw,content_type="application/octet-stream")
    with ThreadPoolExecutor(max_workers=2) as pool: replies=list(pool.map(simultaneous,range(2)))
    assert sorted(reply.status_code for reply in replies)==[200,201]
    assert len({reply.json["version"] for reply in replies})==1
    directory.cleanup()
    print("Original bytes, rejected mismatch, idempotent capture and queued job passed")
    print("Authenticated reservation, replay and conflict passed")
finally:
    with connect() as db:
        db.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(schema))
