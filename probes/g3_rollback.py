"""Run only in the synthetic web-api container. No persisted fixtures."""
from contextlib import contextmanager
from uuid import uuid4
from flask import Flask
from psycopg.errors import ForeignKeyViolation
from app.db import connect
from app.planner import register_planner

with connect() as db:
    version,generation,draft=db.execute("""SELECT version,generation,draft FROM proposal
        WHERE state='approved' ORDER BY created LIMIT 1""").fetchone()
proposal,key=uuid4(),uuid4()

@contextmanager
def failing_commit():
    with connect() as db:
        db.execute("CREATE TEMP TABLE rollback_parent(id int PRIMARY KEY)")
        db.execute("CREATE TEMP TABLE rollback_probe(id int REFERENCES rollback_parent DEFERRABLE INITIALLY DEFERRED)")
        db.execute("""INSERT INTO proposal(id,version,generation,fingerprint,origin,facts,draft)
            VALUES(%s,%s,%s,%s,'synthetic','{}','{}')""",(proposal,version,generation,str(key)))
        yield db
        assert db.execute("SELECT state FROM proposal WHERE id=%s",(proposal,)).fetchone()[0]=="approved"
        db.execute("INSERT INTO rollback_probe VALUES(1)")
        # The constraint is checked when psycopg commits on context exit.

app=Flask(__name__);app.testing=True
register_planner(app,lambda:None,failing_commit)
try:
    app.test_client().post("/api/v1/planner/proposals/"+str(proposal)+"/approve",json=dict(key=str(key),revision=1,fields=draft))
except ForeignKeyViolation:pass
else:raise AssertionError("expected commit failure")
with connect() as db:
    for table in ("planner_approval","planner_item"):
        assert db.execute(f"SELECT count(*) FROM {table} WHERE proposal=%s",(proposal,)).fetchone()[0]==0
    assert not db.execute("SELECT 1 FROM planner_action WHERE key=%s",(key,)).fetchone()
    old=db.execute("SELECT node,layout,x,y,z FROM map_position").fetchall()
    db.execute("INSERT INTO document SELECT gen_random_uuid() FROM generate_series(1,100)")
    new=db.execute("SELECT node,layout,x,y,z FROM map_position").fetchall()
    assert set(old).issubset(new) and len(new)==len(old)+100
    db.rollback()
print("PostgreSQL commit failure rolled back item, audit and request key; 100 additions preserved all prior coordinates")
