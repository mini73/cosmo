"""Exercise the missing-ledger fallback using connection-local tables and a synthetic original approval."""
import json
from pathlib import Path
import re
import subprocess
import sys
from uuid import UUID, uuid4


def verify(proposal):
    from contextlib import nullcontext
    from flask import Flask
    from app.db import connect
    from app.planner import register_planner
    with connect() as db:
        item, revision, snapshot, current, proposal_draft = db.execute("""
          SELECT i.id,a.revision,a.confirmed,i.fields,p.draft FROM public.planner_approval a
          JOIN public.planner_item i ON i.id=a.item JOIN public.proposal p ON p.id=a.proposal
          WHERE p.id=%s AND a.confirmed->>'title' LIKE 'D10 %%'""", (proposal,)).fetchone()
        assert snapshot == proposal_draft and current != snapshot
        db.execute("CREATE TEMP TABLE planner_action (LIKE public.planner_action INCLUDING ALL)")
        db.execute("CREATE TEMP TABLE planner_approval (LIKE public.planner_approval INCLUDING ALL)")
        db.execute("SET LOCAL search_path=pg_temp,public")
        assert db.execute("SELECT count(*) FROM planner_approval").fetchone() == (0,)
        app = Flask(__name__)
        register_planner(app, lambda: None, lambda: nullcontext(db))
        client = app.test_client()
        def replay(fields, rev):
            response = client.post(f"/api/v1/planner/proposals/{proposal}/approve", json={
                "revision": rev, "fields": fields, "key": str(uuid4())})
            return {"status": response.status_code, "body": response.get_json()}
        results = {"snapshotMatch": replay(snapshot, revision), "laterEditedCalendarFields": replay(current, revision),
                   "changedRevision": replay(snapshot, revision+1)}
        assert [r["status"] for r in results.values()] == [200, 409, 409], results
        assert all(r["body"]["item"] == str(item) for r in results.values())
        assert db.execute("SELECT count(*) FROM planner_action").fetchone() == (1,)
        db.rollback()
        actual = db.execute("SELECT count(*) FROM public.planner_approval WHERE proposal=%s", (proposal,)).fetchone()[0]
        assert actual == 1
        return {"mode": "current server with empty connection-local approval/action tables; synthetic compatibility test",
                "proposal": str(proposal), "item": str(item), "snapshot": snapshot["title"], "editedItem": current["title"],
                "responses": results, "publicApprovalAfterRollback": actual}


if sys.argv[1] == "--synthetic":
    print(json.dumps(verify(UUID(sys.argv[2])), ensure_ascii=False))
else:
    base = Path(__file__).resolve().parent
    project = json.loads((Path(sys.argv[1]) / "trial.json").read_text())["project"]
    fixture = json.loads((base / "evidence/d10/approval-readback-red.json").read_text())
    assert re.fullmatch(r"cosmo-a-[a-f0-9]{16}", project) and fixture["project"] == project
    process = subprocess.run(["docker", "exec", "-i", project+"-product-1", "python", "-", "--synthetic", str(UUID(fixture["proposal"]))],
                             input=Path(__file__).read_bytes(), stdout=subprocess.PIPE, check=True, timeout=25)
    data = json.loads(process.stdout)
    (base/"evidence/d10/legacy-synthetic.json").write_text(json.dumps(data, ensure_ascii=False, indent=2)+"\n")
    print("PASS synthetic missing approval ledger, equality, changed fields and revision")
