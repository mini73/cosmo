"""Synthetic originals, edits, failed jobs and a directed relation across two blank Docker volumes."""
import hashlib
import io
import json
import os
from datetime import date,timedelta
from pathlib import Path
import subprocess
import sys
from uuid import uuid4
from psycopg.types.json import Jsonb
from app.db import connect
from app.originals import Originals
from app.recovery import backup, restore, digest
from app.recovery_policy import keep_daily

assert os.environ.get("TRIAL_PORT") and os.path.ismount("/state")
root=Path("/state")
def cmd(*args):
    subprocess.run(args,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)

def make():
    store=Originals(root/"originals")
    ids=[]
    with connect() as db:
        assert db.execute("SELECT count(*) FROM original_version").fetchone()==(0,)
        for title in ("자료 A","자료 B"):
            doc,v=uuid4(),uuid4()
            raw=("합성 백업 본문 "+title).encode()
            sha=hashlib.sha256(raw).hexdigest()
            store.publish(io.BytesIO(raw),len(raw),sha)
            db.execute("INSERT INTO document VALUES(%s)",(doc,))
            db.execute("INSERT INTO original_version(id,document_id,name,sha,size) VALUES(%s,%s,%s,%s,%s)",(v,doc,title,sha,len(raw)))
            ids.append((doc,v))
        a,b=ids
        db.execute("INSERT INTO annotations VALUES(%s,2,%s)",(a[1],Jsonb(dict(title="수정 제목",classification=["합성 분류"]))))
        db.execute("INSERT INTO map_edge VALUES(%s,%s,'reference',%s,%s,1,2,'인용','명시 참조','ref-1')",(a[0],b[0],a[1],b[1]))
        db.execute("INSERT INTO extract_job(id,version,status) VALUES(%s,%s,'failed')",(uuid4(),b[1]))
    snapshot=backup()
    manifest=json.loads((snapshot/"manifest.json").read_text())
    today=date.fromisoformat(manifest["date"])
    dates=[today-timedelta(days=n) for n in range(70)]
    for day in dates[1:]:
        directory=snapshot.parent/("daily-"+day.isoformat());directory.mkdir()
        (directory/"manifest.json").write_text("{}")
    backup("daily")
    remaining={date.fromisoformat(p.name[6:]) for p in snapshot.parent.glob("daily-*")}
    assert remaining==keep_daily(dates) and len(remaining)==11 and set(dates[:7])<=remaining
    directory=Path("/tmp/package");directory.mkdir(mode=0o700)
    cmd("openssl","req","-x509","-newkey","rsa:2048","-noenc","-keyout","/tmp/key","-out","/tmp/cert","-days","1","-subj","/CN=Trial")
    cmd("tar","-C",str(snapshot),"-cf","/tmp/plain.tar",".")
    cmd("openssl","cms","-encrypt","-binary","-aes-256-gcm","-outform","DER","-out",str(directory/"snapshot.cms"),"-in","/tmp/plain.tar","/tmp/cert")
    print("PASS source snapshot; 7 daily plus 4 weekly",flush=True)

def verify():
    assert not (root/"originals").exists()
    cmd("openssl","cms","-decrypt","-binary","-inform","DER","-in","/transfer/snapshot.cms","-inkey","/trial-key","-out","/tmp/clear.tar")
    src=Path("/tmp/input");src.mkdir()
    cmd("tar","-xf","/tmp/clear.tar","-C",str(src))
    if sys.argv[-1] in ("legacy","incomplete"):
        # Pre-Part-3 backups lack the disposable map calculation marker.
        m=json.loads((src/"manifest.json").read_text())
        omitted="map_edge" if sys.argv[-1]=="incomplete" else "map_relation_snapshot"
        for key in ("schema","tables"): del m[key][omitted]
        (src/"manifest.json").write_text(json.dumps(m))
        (src/(omitted+".copy")).unlink()
    ledger=Path("/tmp/ledger");ledger.write_text("[]")
    if sys.argv[-1]=="incomplete":
        try: restore(src,ledger)
        except ValueError as exc:
            assert str(exc)=="백업 스키마 불일치"
        else:
            raise AssertionError("incomplete application data accepted")
        with connect() as db:
            assert db.execute("SELECT count(*) FROM original_version").fetchone()==(0,)
        print("PASS incomplete backup rejected before data import",flush=True)
        return
    restore(src,ledger)
    with connect() as db:
        rows=db.execute("SELECT name,sha FROM original_version").fetchall()
        assert len(rows)==2
        for name,sha in rows:
            assert digest(root/"originals"/sha)==sha==hashlib.sha256(("합성 백업 본문 "+name).encode()).hexdigest()
        assert db.execute("SELECT revision,fields FROM annotations").fetchone()==(2,dict(title="수정 제목",classification=["합성 분류"]))
        assert db.execute("SELECT a.name,b.name,e.block,e.reason FROM map_edge e JOIN original_version a ON a.id=e.source_version JOIN original_version b ON b.id=e.target_version").fetchall()==[("자료 A","자료 B",2,"인용")]
        assert db.execute("SELECT name,status FROM extract_job JOIN original_version ON original_version.id=version").fetchall()==[("자료 B","failed")]
        assert db.execute("SELECT paused FROM assistant_settings").fetchone()==(True,)
    print("PASS fresh-volume restore: original hashes, annotation, classification, relation, failed extract and paused AI",flush=True)

(make if sys.argv[1]=="make" else verify)()
