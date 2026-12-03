"""After a forced restart, recheck all frozen originals and old generation URLs."""
import hashlib,json
from pathlib import Path
import g1
g1.csrf=g1.call("/login",{"password":Path("runtime/part2-test-password").read_text()})["csrf"]
expected={m["path"]:m["sha256"] for m in json.loads(Path("generated/complete-manifest.json").read_text())}
rows=json.loads(Path("runtime/g1-results.json").read_text())
for row in rows:
    v=row["version"]
    assert hashlib.sha256(g1.call("/api/v1/originals/"+v)).hexdigest()==expected[row["path"]]
    first=g1.call(f"/api/v1/extractions/{v}/1")
    current=g1.call(f"/api/v1/extractions/{v}/"+str(row["generation"]))
    assert len(current["blocks"])==row["blocks"]
    assert "blocks" in first
print("after restart: all",len(rows),"SHA-256s and old/current generation URLs recovered")
