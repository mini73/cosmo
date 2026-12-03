"""Fallback restore into a new DB and empty directory inside the synthetic stack."""
import json
import sys
import tempfile
from pathlib import Path
from uuid import uuid4
from unittest.mock import patch

import psycopg
from psycopg import sql
from app import db, recovery

snapshot = Path(sys.argv[1])
name = "g5_fixture_" + uuid4().hex
with db.connect() as admin:
    admin.autocommit = True
    admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    parameters = admin.info.get_parameters()
    parameters.update(dbname=name,password=Path("/run/secrets/db_password").read_text().strip())
    try:
        manifest = json.loads((snapshot/"manifest.json").read_text())
        ledger = [str(r[0]) for r in admin.execute("SELECT id FROM deleted_source UNION SELECT target FROM deletion_job")]
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp)
            deletions = target/"ledger.json"
            deletions.write_text(json.dumps(ledger))
            def connect():return psycopg.connect(**parameters)
            with patch.object(db,"connect",connect), patch.object(recovery,"connect",connect):
                recovery.restore(snapshot,deletions,target)
            with connect() as recovered:
                assert recovered.execute("SELECT paused FROM assistant_settings").fetchone()[0]
                assert recovered.execute("SELECT password IS NULL FROM owner").fetchone()[0]
                assert recovered.execute("SELECT count(*) FROM planner_approval").fetchone()[0] == manifest["tables"]["planner_approval"][0]
                assert recovered.execute("SELECT count(*) FROM search_passage").fetchone()[0] == manifest["tables"]["search_passage"][0]
                assert len(list((target/"originals").iterdir()))==len(manifest["blobs"])
            print("empty directory and fresh database restored:",len(manifest["blobs"]),"hashed originals,",len(manifest["tables"]),"tables; AI paused")
    finally:
        admin.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(name)))
