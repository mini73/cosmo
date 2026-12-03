"""Rollback-only regression against the legacy synthetic index remaining in the G1/G2 database."""
from uuid import uuid4
from app.db import connect
from app.retention import erase_rows
with connect() as db:
    v,doc=uuid4(),uuid4()
    db.execute("INSERT INTO document VALUES(%s)",(doc,))
    db.execute("INSERT INTO original_version(id,document_id,sha,name,size,trashed_at) VALUES(%s,%s,%s,'합성 잔여 색인',0,now())",(v,doc,"0"*64))
    db.execute("""INSERT INTO public.semantic_index(source,epoch,model,embedding)
        VALUES(%s,nextval('passage_epoch'),'legacy',array_fill(0.0::real,ARRAY[384])::vector)""",(v,))
    db.execute("INSERT INTO rebuild_queue VALUES(%s,false)",(v,))
    erase_rows(db,v)
    assert not db.execute("SELECT 1 FROM public.semantic_index WHERE source=%s",(v,)).fetchone()
    assert not db.execute("SELECT 1 FROM rebuild_queue WHERE id=%s",(v,)).fetchone()
    db.rollback()
print("previous model embedding and queued rebuild removed with erased version")
