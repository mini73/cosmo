"""Create a pre-deletion snapshot with a shared blob and a derived answer in synthetic Docker."""
import hashlib,io,json,uuid
from psycopg.types.json import Jsonb
from app.db import connect
from app.originals import Originals
from app.recovery import backup
from app.retention import step
store=Originals("/state/originals")
base,shared,derived=[uuid.uuid4() for _ in range(3)];record=uuid.uuid4()
with connect() as db:
    for i,v in enumerate([base,shared,derived]):
        raw=("합성 "+str(base)+(" 일반" if i<2 else " 인용")).encode()
        sha=hashlib.sha256(raw).hexdigest();store.publish(io.BytesIO(raw),len(raw),sha)
        doc=uuid.uuid4();db.execute("INSERT INTO document VALUES(%s)",(doc,))
        db.execute("INSERT INTO original_version(id,document_id,name,sha,size) VALUES(%s,%s,%s,%s,%s)",(v,doc,"공유 시험",sha,len(raw)))
        db.execute("INSERT INTO original_check(sha,state) VALUES(%s,'ready') ON CONFLICT DO NOTHING",(sha,))
    db.execute("INSERT INTO ai_record(id,purpose,question,model,policy_revision,sources,answer,cache_key) VALUES(%s,'ask','합성 질문','fake',1,%s,%s,%s)",(record,Jsonb([dict(version=str(base),generation=1)]),Jsonb(dict(parts=[dict(text="합성 인용")])),str(record)))
    db.execute("INSERT INTO derived_source VALUES(%s,%s)",(derived,record))
snap=backup()
with connect() as db:
    db.execute("UPDATE original_version SET trashed_at=now() WHERE id=%s",(base,))
    assert not db.execute("SELECT 1 FROM visible_version WHERE id=%s",(derived,)).fetchone()
    db.execute("INSERT INTO deletion_job(target,state) VALUES(%s,'queued')",(base,))
while step(connect,store):pass
with connect() as db:
    assert not db.execute("SELECT 1 FROM original_version WHERE id=ANY(%s)",([base,derived],)).fetchone()
    sha=db.execute("SELECT sha FROM original_version WHERE id=%s",(shared,)).fetchone()[0]
    assert store.path(sha).is_file()
    assert db.execute("SELECT answer->>'deleted' FROM ai_record WHERE id=%s",(record,)).fetchone()[0]=="true"
print(json.dumps(dict(snapshot=snap.name,base=str(base),derived=str(derived),shared=str(shared),record=str(record))))
