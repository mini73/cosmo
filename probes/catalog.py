"""Index the locally generated corpus after running the independent format probes."""
import hashlib
import json
from pathlib import Path
from collections import Counter
root = Path("generated")
rows = []
for path in sorted(root.rglob("*")):
    if path.is_file() and path.suffix != ".json":
        rows.append({"path":path.relative_to(root).as_posix(),
                     "sha256":hashlib.sha256(path.read_bytes()).hexdigest()})
counts = Counter(Path(row["path"]).suffix for row in rows)
required = "pdf doc docx hwp hwpx ppt pptx xls xlsx csv txt md png jpg webp heic html".split()
assert all(counts["."+fmt]>=3 for fmt in required),counts
(root / "complete-manifest.json").write_text(json.dumps(rows,indent=2))
print(len(rows),dict(sorted(counts.items())))
