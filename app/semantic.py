import http.client
import json
import time
import psycopg
from .db import connect

MODEL="minilm-multilingual:2c4055b:mean128-single"

def encode(texts):
    conn=http.client.HTTPConnection("encoder",8060,timeout=4)
    try:
        conn.request("POST","/encode",json.dumps(texts).encode(),{"Content-Type":"application/json"})
        reply=conn.getresponse()
        if reply.status!=200: raise OSError("local encoder unavailable")
        return json.loads(reply.read())
    finally: conn.close()

def update():
    with connect() as db:
        db.execute("SELECT pg_advisory_xact_lock_shared(901101,2)")
        rows=db.execute("""SELECT p.epoch,left(p.body,4096) FROM search_passage p
            WHERE NOT EXISTS(SELECT 1 FROM passage_vector s WHERE s.epoch=p.epoch AND s.model=%s)
            AND p.body<>'' ORDER BY p.epoch LIMIT 32""",(MODEL,)).fetchall()
    if not rows: return False
    vectors=encode([r[1] for r in rows])
    with connect() as db:
        db.execute("SELECT pg_advisory_xact_lock_shared(901101,2)")
        for (epoch,_),vector in zip(rows,vectors,strict=True):
            db.execute("""INSERT INTO passage_vector SELECT epoch,%s,%s::vector FROM search_passage
                WHERE epoch=%s FOR KEY SHARE ON CONFLICT DO NOTHING""",(MODEL,json.dumps(vector),epoch))
    return True

if __name__=="__main__":
    while True:
        try:
            if not update(): time.sleep(3)
        except (OSError,http.client.HTTPException,ValueError,psycopg.Error): time.sleep(5)
