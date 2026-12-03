import subprocess
from uuid import uuid4
from pathlib import Path
cmd=["docker","compose","-p","gyeol-part2-test","--profile","semantic"]
def image(service):return subprocess.check_output(["docker","inspect","--format","{{.Image}}",subprocess.check_output(cmd+["ps","-q",service],text=True).strip()],text=True).strip()
old=image("web-api");bad=image("parser")
def count():return subprocess.check_output(cmd+["exec","-T","db","psql","-U","postgres","-Atc","select count(*) from planner_item"],text=True)
before=count()
for prefix,candidate,success in [("gyeol-g4-migration-ok",old,True),("gyeol-g4-migration-fail",bad,False)]:
    target=prefix+"-"+uuid4().hex[:6]
    args=["python3","upgrade-local.py","gyeol-part2-test",target,candidate]
    if not success:args.append("--switch")
    with Path("runtime/"+target+".log").open("w") as f:result=subprocess.run(args,stdout=f,stderr=f)
    assert (result.returncode==0)==success,(target,result.returncode)
    if not success:
        log=Path("runtime/"+target+".log").read_text()
        assert "app.bootstrap" in log and ("No module named" in log or "executable file not found" in log or "Read-only file system: '/ipc/parser.sock'" in log),log[-2000:]
    assert before==count() and image("web-api")==old
print("candidate validated on restored data; incompatible candidate failed, previous pinned image and item count recovered")
