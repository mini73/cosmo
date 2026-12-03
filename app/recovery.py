"""Local snapshots. Restore runs only against a new, offline database and state volume."""
import argparse
import hashlib
import json
import os
import re
import shutil
import tempfile
from datetime import date,datetime
from pathlib import Path
from uuid import UUID,uuid4
from zoneinfo import ZoneInfo
from psycopg import sql
from .db import connect,initialize
from .recovery_policy import keep_daily
from .originals import Originals
from .retention import step

ROOT=Path("/state")
EXCLUDED={"owner","heartbeat","ai_permission","ai_run","assistant_settings","semantic_index"}
def digest(path):
    with path.open("rb") as source:return hashlib.file_digest(source,"sha256").hexdigest()

def schema(db):
    rows=db.execute("""SELECT table_name,column_name,udt_name FROM information_schema.columns
        JOIN information_schema.tables USING(table_catalog,table_schema,table_name)
        WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name,ordinal_position""")
    result={}
    for table,column,kind in rows:
        if table not in EXCLUDED:result.setdefault(table,[]).append([column,kind])
    return result

def latest_backup_date(root=ROOT):
    base=root/"backups"
    if not base.is_dir():
        return None
    completed=(p for p in base.iterdir() if p.is_dir() and p.name.startswith(("manual-","daily-")))
    newest=max(completed,key=lambda p:p.stat().st_mtime_ns,default=None)
    if newest is None:
        return None
    manifest=json.loads((newest/"manifest.json").read_text())
    return date.fromisoformat(manifest["date"]).isoformat()


def backup(kind="manual",root=ROOT,database=connect):
    today=datetime.now(ZoneInfo("Asia/Seoul")).date()
    base=root/"backups";base.mkdir(mode=0o700,exist_ok=True)
    final=base/(f"daily-{today}" if kind=="daily" else "manual-"+str(uuid4()))
    with database() as guard:
        guard.execute("SELECT pg_advisory_xact_lock(901101,1)")
        if kind=="daily" and final.exists():return final
        tmp=Path(tempfile.mkdtemp(dir=base,prefix=".writing-"))
        try:
            manifest={"format":1,"tables":{},"blobs":{},"sequences":{},"date":today.isoformat()}
            with database() as db:
                db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
                manifest["schema"]=schema(db)
                for table in manifest["schema"]:
                    target=tmp/(table+".copy")
                    with target.open("wb") as out, db.cursor().copy(sql.SQL("COPY {} TO STDOUT").format(sql.Identifier(table))) as copy:
                        for chunk in copy:out.write(chunk)
                    manifest["tables"][table]=[db.execute(sql.SQL("SELECT count(*) FROM {}").format(sql.Identifier(table))).fetchone()[0],digest(target)]
                for seq, in db.execute("SELECT sequencename FROM pg_sequences WHERE schemaname='public'"):
                    manifest["sequences"][seq]=list(db.execute(sql.SQL("SELECT last_value,is_called FROM {}").format(sql.Identifier(seq))).fetchone())
                (tmp/"originals").mkdir()
                for sha,size in db.execute("SELECT DISTINCT sha,size FROM original_version"):
                    dest=tmp/"originals"/sha
                    shutil.copyfile(root/"originals"/sha,dest)
                    if dest.stat().st_size!=size or digest(dest)!=sha:raise ValueError("원본 해시 또는 크기 불일치")
                    manifest["blobs"][sha]=size
            (tmp/"manifest.json").write_text(json.dumps(manifest,sort_keys=True))
            for file in tmp.rglob("*"):
                if file.is_file():
                    with file.open("rb") as f:os.fsync(f.fileno())
            tmp.rename(final)
        finally:
            if tmp.exists():shutil.rmtree(tmp)
        if kind=="daily":
            daily={date.fromisoformat(p.name[6:]):p for p in base.glob("daily-????-??-??") if (p/"manifest.json").is_file()}
            for day in daily.keys()-keep_daily(daily):shutil.rmtree(daily[day])
    return final

def restore(src,ledger,root=ROOT):
    """Input is a trusted local snapshot. No DB commands are read from the snapshot."""
    with connect() as db:
        if db.execute("SELECT to_regclass('public.owner') IS NOT NULL").fetchone()[0]:
            raise ValueError("초기화 전 새 복구 DB가 필요합니다.")
    if (root/"originals").exists() and any((root/"originals").iterdir()):raise ValueError("새 원본 볼륨이 필요합니다.")
    initialize()
    m=json.loads((src/"manifest.json").read_text())
    legacy=m["schema"].get("semantic_index")
    if legacy==[["source","uuid"],["epoch","int8"],["model","text"],["embedding","vector"]]:
        if digest(src/"semantic_index.copy")!=m["tables"]["semantic_index"][1]:raise ValueError("이전 색인 해시 불일치")
        del m["tables"]["semantic_index"],m["schema"]["semantic_index"]
    ids=[UUID(i) for i in json.loads(ledger.read_text())]
    with connect() as db:
        db.execute("SELECT pg_advisory_xact_lock(901101,1)")
        actual=schema(db)
        # Older snapshots predate the whole-map calculation marker. A fresh DB
        # already has the empty marker table; the map can populate it again.
        if "map_relation_snapshot" not in m["schema"] and "map_relation_snapshot" not in m["tables"]:
            actual.pop("map_relation_snapshot",None)
        if m["format"]!=1 or m["schema"]!=actual or set(m["tables"])!=set(actual):raise ValueError("백업 스키마 불일치")
        if db.execute("""SELECT EXISTS(SELECT id FROM original_version UNION ALL SELECT id FROM collected_link
            UNION ALL SELECT id FROM planner_item) OR (SELECT password IS NOT NULL FROM owner WHERE id=1)""").fetchone()[0]:raise ValueError("새 복구 볼륨이 필요합니다.")
        if (root/"originals").exists() and any((root/"originals").iterdir()):raise ValueError("빈 원본 볼륨이 필요합니다.")
        tmp=Path(tempfile.mkdtemp(dir=root,prefix=".restore-"))
        try:
            for sha,size in m["blobs"].items():
                if not re.fullmatch("[a-f0-9]{64}",sha):raise ValueError("잘못된 원본 이름")
                shutil.copyfile(src/"originals"/sha,tmp/sha)
                if (tmp/sha).stat().st_size!=size or digest(tmp/sha)!=sha:raise ValueError("복구 원본 불일치")
            db.execute("SET LOCAL session_replication_role=replica")
            for table in actual:
                file=src/(table+".copy")
                if digest(file)!=m["tables"][table][1]:raise ValueError("백업 표 해시 불일치")
                ident=sql.Identifier(table)
                db.execute(sql.SQL("DELETE FROM {}").format(ident))
                with file.open("rb") as source,db.cursor().copy(sql.SQL("COPY {} FROM STDIN").format(ident)) as copy:
                    while chunk:=source.read(1024*1024):copy.write(chunk)
                if db.execute(sql.SQL("SELECT count(*) FROM {}").format(ident)).fetchone()[0]!=m["tables"][table][0]:raise ValueError("복구 건수 불일치")
            if dict(db.execute("SELECT DISTINCT sha,size FROM original_version"))!=m["blobs"]:raise ValueError("복구 표와 원본 목록 불일치")
            seqs={r[0] for r in db.execute("SELECT sequencename FROM pg_sequences WHERE schemaname='public'")}
            if seqs!=set(m["sequences"]):raise ValueError("시퀀스 불일치")
            for seq,(val,used) in m["sequences"].items():db.execute("SELECT setval(%s,%s,%s)",(seq,val,used))
            db.execute("SET LOCAL session_replication_role=origin")
            db.execute("UPDATE assistant_settings SET paused=true,wait_reason='',policy_revision=policy_revision+1")
            db.execute("UPDATE extract_job SET status='queued',token=NULL,expires=NULL WHERE status='running'")
            for i in ids:
                db.execute("INSERT INTO deleted_source VALUES(%s) ON CONFLICT DO NOTHING",(i,))
                if db.execute("SELECT id FROM original_version WHERE id=%s UNION ALL SELECT id FROM collected_link WHERE id=%s",(i,i)).fetchone():
                    db.execute("INSERT INTO deletion_job(target,state) VALUES(%s,'queued') ON CONFLICT DO NOTHING",(i,))
            tmp.replace(root/"originals")
        finally:
            if tmp.exists():shutil.rmtree(tmp)
    while step(connect,Originals(root/"originals")):pass

def index_missing(all_sources=False):
    with connect() as db:
        db.execute("CREATE TABLE IF NOT EXISTS rebuild_queue(id uuid PRIMARY KEY,link boolean NOT NULL)")
        for table,link in [('original_version',False),('collected_link',True)]:
            db.execute(sql.SQL("""INSERT INTO rebuild_queue SELECT id,%s FROM {} v WHERE %s OR NOT EXISTS
                (SELECT 1 FROM search_passage WHERE source=v.id) ON CONFLICT DO NOTHING""").format(sql.Identifier(table)),(link,all_sources))
    while True:
        with connect() as db:
            row=db.execute("SELECT id,link FROM rebuild_queue ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED").fetchone()
            if not row:return
            db.execute("""CREATE TEMP TABLE preserved_vector ON COMMIT DROP AS
                SELECT p.kind,p.block,p.body,v.model,v.embedding FROM search_passage p JOIN passage_vector v USING(epoch)
                WHERE p.source=%s""",(row[0],))
            db.execute("SELECT refresh_link_index(%s)" if row[1] else "SELECT refresh_file_index(%s)",(row[0],))
            db.execute("""INSERT INTO passage_vector SELECT p.epoch,v.model,v.embedding FROM search_passage p
                JOIN preserved_vector v USING(kind,block,body) WHERE p.source=%s ON CONFLICT DO NOTHING""",(row[0],))
            db.execute("DELETE FROM rebuild_queue WHERE id=%s",(row[0],))

if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("action",choices=["backup","daily","restore","ledger","reindex","resume-index"])
    cli.add_argument("args",nargs="*")
    opt=cli.parse_args()
    if opt.action in ("backup","daily"):print(backup("daily" if opt.action=="daily" else "manual"))
    elif opt.action=="restore":restore(*map(Path,opt.args))
    elif opt.action=="ledger":
        with connect() as db:print(json.dumps([str(r[0]) for r in db.execute("SELECT id FROM deleted_source UNION SELECT target FROM deletion_job")]))
    else:index_missing(opt.action=="reindex")
