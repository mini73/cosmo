"""Local synthetic encrypted-backup verification. Does not access owner documents."""
from pathlib import Path
import json,hashlib
root=next(Path("runtime/g4-crypto/decoded").glob("manual-*"))
m=json.loads((root/"manifest.json").read_text())
for name,(_,sha) in m["tables"].items():assert hashlib.sha256((root/(name+".copy")).read_bytes()).hexdigest()==sha
for sha in m["blobs"]:assert hashlib.sha256((root/"originals"/sha).read_bytes()).hexdigest()==sha
assert "owner" not in m["tables"] and "ai_permission" not in m["tables"]
print("decrypted snapshot:",len(m["tables"]),"tables,",len(m["blobs"]),"verified originals")
