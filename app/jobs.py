from uuid import uuid4
from .classification import store_labels
from psycopg.types.json import Jsonb


def claim(db):
    return db.execute("""UPDATE extract_job SET status='running',token=%s,expires=now()+interval '150 seconds'
        WHERE id=(SELECT id FROM extract_job WHERE status='queued' OR (status='running' AND expires<now())
        ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id,version,generation,token""",(uuid4(),)).fetchone()


def finish(db,ticket,result):
    status=result["status"]
    if status not in ("ready","partial","failed","unsupported"):
        raise ValueError("invalid extraction outcome")
    job,version,generation,token=ticket
    changed=db.execute("""UPDATE extract_job SET status=%s,token=NULL,expires=NULL WHERE id=%s
        AND version=%s AND generation=%s AND token=%s AND status='running' AND expires>=now()""",
        (status,job,version,generation,token)).rowcount
    if changed:
        db.execute("INSERT INTO extraction(version,generation,result) VALUES(%s,%s,%s)",
                   (version,generation,Jsonb(result)))
        if status in ("ready","partial"):
            store_labels(db,version,generation)
    return bool(changed)


def change(db,version,action):
    if action=="cancel":
        return db.execute("""UPDATE extract_job SET status='cancelled',token=NULL,expires=NULL
            WHERE version=%s AND status IN ('queued','running')""",(version,)).rowcount
    if action=="reprocess":
        return db.execute("""UPDATE extract_job SET status='queued',generation=generation+1,token=NULL,expires=NULL
            WHERE version=%s AND status IN ('ready','partial','failed','unsupported','cancelled')""",(version,)).rowcount
    if action=="retry":
        return db.execute("""UPDATE extract_job SET status='queued',generation=generation+1,token=NULL,expires=NULL
            WHERE version=%s AND status IN ('partial','failed','unsupported','cancelled')""",(version,)).rowcount
    return 0
