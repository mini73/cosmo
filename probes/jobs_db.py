"""Run in the synthetic test Compose project. All changes roll back."""
from uuid import uuid4
from app.db import connect
from app.jobs import claim, finish, change

with connect() as db:
    # Isolate real SQL behavior from other workers and synthetic browser data.
    for table in ("extract_job","extraction"):
        db.execute(f"CREATE TEMP TABLE {table} (LIKE public.{table} INCLUDING ALL)")
    job, version = uuid4(), uuid4()
    db.execute("INSERT INTO extract_job(id,version) VALUES (%s,%s)",(job,version))
    first = claim(db)
    assert claim(db) is None
    db.execute("UPDATE extract_job SET expires=now()-interval '1 minute'")
    second = claim(db)
    assert first[3] != second[3]
    assert not finish(db,first,{"status":"ready","blocks":[]})
    assert change(db,version,"cancel")
    assert not finish(db,second,{"status":"ready","blocks":[]})
    assert change(db,version,"retry")
    third=claim(db)
    assert finish(db,third,{"status":"partial","blocks":[]})
    assert not finish(db,third,{"status":"partial","blocks":[]})
    assert db.execute("SELECT count(*) FROM extraction").fetchone()==(1,)
    db.rollback()
print("lease expiry, late publication, cancellation, retry and immutable generation passed")
