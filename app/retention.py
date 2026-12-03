"""Local retention and retryable erasure, with PostgreSQL as the job ledger."""
import hashlib
import json
from flask import abort,jsonify,request

def scope(db,target):
    return [r[0] for r in db.execute("""WITH RECURSIVE affected(id) AS (
        SELECT id FROM original_version WHERE document_id=(SELECT document_id FROM original_version WHERE id=%s)
        UNION SELECT d.version FROM affected v JOIN ai_record a
        ON a.sources @> jsonb_build_array(jsonb_build_object('version',v.id::text))
        JOIN derived_source d ON d.record=a.id)
        SELECT id FROM affected ORDER BY id""",(target,))]

def inspect(db,target):
    row=db.execute("SELECT name,trashed_at FROM original_version WHERE id=%s UNION ALL SELECT url,trashed_at FROM collected_link WHERE id=%s",(target,target)).fetchone()
    if not row:abort(404)
    if not row[1]:abort(409)
    ids=scope(db,target) or [target]
    evidence=db.execute("""SELECT count(*) FROM ai_record a WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(a.sources)s
        WHERE (s->>'version')::uuid=ANY(%s))""",(ids,)).fetchone()[0]
    proposals=db.execute("SELECT count(*) FROM proposal WHERE version=ANY(%s)",(ids,)).fetchone()[0]
    confirmed=db.execute("""SELECT count(*) FROM planner_item i JOIN proposal p ON p.id=i.proposal
        WHERE p.version=ANY(%s) AND NOT i.removed""",(ids,)).fetchone()[0]
    values=[str(target),row[1].isoformat(),[str(i) for i in ids],evidence,proposals,confirmed]
    return dict(title=row[0],versions=len(ids),answers=evidence,proposals=proposals,confirmed=confirmed,
                confirmation=hashlib.sha256(json.dumps(values).encode()).hexdigest())

def erase_rows(db,target):
    ids=scope(db,target) or [target]
    docs=[r[0] for r in db.execute("SELECT DISTINCT document_id FROM original_version WHERE id=ANY(%s)",(ids,))]
    blobs=[r[0] for r in db.execute("SELECT DISTINCT sha FROM original_version WHERE id=ANY(%s)",(ids,))]
    # Keep owner-confirmed values and their approval provenance. Erase the source facts.
    props=[r[0] for r in db.execute("SELECT id FROM proposal WHERE version=ANY(%s)",(ids,))]
    db.execute("DELETE FROM planner_chat WHERE proposal=ANY(%s::uuid[])",(props,))
    db.execute("""UPDATE proposal SET version=NULL,facts='{"deleted":true}',draft='{}',fingerprint=id::text
        WHERE id=ANY(%s::uuid[]) AND state='approved'""",(props,))
    db.execute("DELETE FROM proposal WHERE version=ANY(%s)",(ids,))
    db.execute("DELETE FROM derived_source WHERE version=ANY(%s)",(ids,))
    db.execute("""UPDATE ai_record a SET question='',answer='{"deleted":true,"parts":[]}' WHERE EXISTS(
        SELECT 1 FROM jsonb_array_elements(a.sources)s WHERE (s->>'version')::uuid=ANY(%s))""",(ids,))
    if db.execute("SELECT to_regclass('public.semantic_index') IS NOT NULL").fetchone()[0]:
        db.execute("DELETE FROM public.semantic_index WHERE source=ANY(%s)",(ids,))
    db.execute("DELETE FROM rebuild_queue WHERE id=ANY(%s)",(ids,))
    db.execute("DELETE FROM map_edge WHERE source_version=ANY(%s) OR target_version=ANY(%s)",(ids,ids))
    for table,column in [('edit_history','version'),('annotations','version'),('suggested_label','version'),
        ('classification_rule','owner_version'),('ai_permission','version'),('planner_source','version'),
        ('search_passage','source'),('search_feedback','source'),('extraction','version'),('extract_job','version')]:
        db.execute(f"DELETE FROM {table} WHERE {column}=ANY(%s)",(ids,))
    batches=[r[0] for r in db.execute("SELECT DISTINCT batch FROM capture WHERE version=ANY(%s)",(ids,))]
    for batch in batches:
        db.execute("""UPDATE intake_batch SET manifest=coalesce((SELECT jsonb_agg(entry) FROM jsonb_array_elements(manifest) entry
            WHERE NOT EXISTS(SELECT 1 FROM capture WHERE batch=%s AND file_key=entry->>'key' AND version=ANY(%s))),'[]') WHERE key=%s""",(batch,ids,batch))
    db.execute("DELETE FROM capture WHERE version=ANY(%s)",(ids,))
    db.execute("DELETE FROM original_version WHERE id=ANY(%s)",(ids,))
    db.execute("DELETE FROM link_attempt WHERE link=%s",(target,))
    db.execute("DELETE FROM link_note WHERE link=%s",(target,))
    db.execute("DELETE FROM collected_link WHERE id=%s",(target,))
    db.execute("DELETE FROM document WHERE id=ANY(%s::uuid[]) AND NOT EXISTS(SELECT 1 FROM original_version v WHERE v.document_id=document.id)",(docs,))
    db.execute("DELETE FROM map_position WHERE node=ANY(%s) AND NOT EXISTS(SELECT 1 FROM document WHERE id=node)",(docs+[target],))
    db.execute("INSERT INTO deleted_source SELECT unnest(%s::uuid[]) ON CONFLICT DO NOTHING",(ids,))
    return blobs

def step(database,originals):
    with database() as db:
        db.execute("SELECT pg_advisory_xact_lock(901101,1)")
        job=db.execute("SELECT target,state,blobs FROM deletion_job WHERE state<>'done' ORDER BY created LIMIT 1 FOR UPDATE SKIP LOCKED").fetchone()
        if not job:return False
        target,state,blobs=job
        if state=="queued":
            blobs=erase_rows(db,target)
            db.execute("UPDATE deletion_job SET state='cleanup',blobs=%s WHERE target=%s",(blobs,target))
        else:
            for sha in blobs:
                if not db.execute("SELECT 1 FROM original_version WHERE sha=%s",(sha,)).fetchone():
                    originals.path(sha).unlink(missing_ok=True)
                    for file in (originals.root/"quarantine").glob(sha+"-*"):file.unlink(missing_ok=True)
                    db.execute("DELETE FROM original_check WHERE sha=%s",(sha,))
            db.execute("UPDATE deletion_job SET state='done',blobs='{}' WHERE target=%s",(target,))
        return True

def register_retention(app,authorize,database):
    @app.errorhandler(404)
    def missing_resource(error):
        args=request.view_args or {}
        resource=next((args[k] for k in ("version","v","link") if k in args),None)
        if resource is not None:
            with database() as db:
                if db.execute("SELECT 1 FROM deleted_source WHERE id=%s",(resource,)).fetchone():
                    return jsonify(code="source_deleted",reason="영구 삭제된 자료입니다.",error="영구 삭제된 자료입니다.",retryable=False),410
        return error

    @app.get("/api/v1/retention")
    def trash_list():
        authorize()
        with database() as db:
            rows=db.execute("""SELECT id,name,trashed_at FROM original_version WHERE trashed_at IS NOT NULL
                UNION ALL SELECT id,url,trashed_at FROM collected_link WHERE trashed_at IS NOT NULL ORDER BY 3 DESC""").fetchall()
            jobs=[dict(id=str(i),state=s) for i,s in db.execute("SELECT target,state FROM deletion_job ORDER BY created DESC LIMIT 100")]
        return jsonify(trash=[dict(id=str(i),title=n,since=t.isoformat()) for i,n,t in rows],jobs=jobs,automatic=False)

    @app.get("/api/v1/retention/<uuid:target>/<action>")
    def retention_info(target,action):
        authorize()
        with database() as db:
            if action=="impact":return jsonify(inspect(db,target))
            if action!="status":abort(404)
            row=db.execute("SELECT state FROM deletion_job WHERE target=%s",(target,)).fetchone()
            if not row:abort(404)
            return jsonify(state=row[0])

    @app.post("/api/v1/retention/<uuid:target>/<action>")
    def retention_change(target,action):
        authorize()
        with database() as db:
            db.execute("SELECT pg_advisory_xact_lock(901101,1)")
            job=db.execute("SELECT state FROM deletion_job WHERE target=%s",(target,)).fetchone()
            if job:
                if action=="purge":return jsonify(state=job[0])
                abort(409)
            if action=="purge":
                body=request.get_json()
                if not isinstance(body,dict) or body.get("confirmation")!=inspect(db,target)["confirmation"]:abort(409)
                db.execute("INSERT INTO deletion_job(target,state) VALUES(%s,'queued')",(target,))
                return jsonify(state="queued"),202
            if action not in ("trash","restore"):abort(404)
            stamp="coalesce(trashed_at,now())" if action=="trash" else "NULL"
            versions=scope(db,target)
            if versions and db.execute("SELECT 1 FROM deletion_job WHERE target=ANY(%s) AND state<>'done'",(versions,)).fetchone():abort(409)
            n=db.execute(f"UPDATE original_version SET trashed_at={stamp} WHERE document_id=(SELECT document_id FROM original_version WHERE id=%s)",(target,)).rowcount
            if not n:n=db.execute(f"UPDATE collected_link SET trashed_at={stamp} WHERE id=%s",(target,)).rowcount
            if not n:abort(404)
        return jsonify(changed=True)
