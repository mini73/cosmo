"""One first request per fresh app process after restart of the isolated DB and model."""
import json,subprocess
from pathlib import Path
base=["docker","compose","-p","gyeol-g4-perf","--profile","semantic"]
out=Path("runtime/g4-cold.jsonl")
with out.open("w") as f:
    for n in range(50):
        subprocess.run(base+["restart","-t","1","db","encoder"],stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,check=True)
        subprocess.run(base+["up","--wait","-d","--pull","never","db","encoder"],stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,check=True)
        with Path("probes/g4_bench.py").open() as probe:
            result=subprocess.run(base+["run","--rm","-T","--no-deps","web-api","python","-","cold",str(n)],stdin=probe,capture_output=True,text=True)
        if result.returncode:raise RuntimeError(result.stderr[-900:])
        data=json.loads(result.stdout.splitlines()[-1]);f.write(json.dumps(data["seconds"])+"\n");f.flush()
