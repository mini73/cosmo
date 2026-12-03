import re
from .db import connect
from .originals import Originals


def reconcile(database=connect, store=None):
    store = store or Originals("/state/originals")
    with database() as db:
        db.execute("SELECT pg_advisory_xact_lock(901101,1)")
        if store.root.exists():
            for pending in store.root.glob(".pending-*"):
                quarantine = store.root / "quarantine"
                quarantine.mkdir(exist_ok=True)
                pending.rename(quarantine/pending.name)
        hashes = {row[0] for row in db.execute("SELECT DISTINCT sha FROM original_version")}
    if store.root.exists():
        hashes.update(p.name for p in store.root.iterdir() if re.fullmatch("[0-9a-f]{64}", p.name))
    for sha in hashes:
        with database() as db:
            db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))",(sha,))
            referenced = bool(db.execute("SELECT 1 FROM original_version WHERE sha=%s LIMIT 1",(sha,)).fetchone())
            state = store.inspect(sha, referenced)
            db.execute("""INSERT INTO original_check(sha,state) VALUES (%s,%s)
                ON CONFLICT(sha) DO UPDATE SET state=CASE WHEN original_check.state='quarantined'
                AND excluded.state='missing' THEN original_check.state ELSE excluded.state END, checked=now()""",
                (sha,state))
