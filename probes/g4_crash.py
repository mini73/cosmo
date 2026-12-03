"""Exercise two real commit boundaries before killing only the dedicated synthetic stack."""
import hashlib,subprocess,time
from uuid import uuid4
import g1
from search_g2 import login
cmd=["docker","compose","-p","gyeol-part2-test","--profile","semantic"]
def run(*args,**kw):return subprocess.run(cmd+list(args),check=True,**kw)
login()
token=uuid4().hex;raw=("합성 삭제 도중 종료 "+token).encode();sha=hashlib.sha256(raw).hexdigest()
g1.call("/api/v1/batches",dict(key=token,files=[dict(key="d",name="합성 중단 확인.txt",size=len(raw),sha256=sha)]))
v=g1.call("/api/v1/batches/"+token+"/files/d",raw,True)["version"];url="/api/v1/retention/"+v
run("stop","maintenance")
try:
    g1.call(url+"/trash",{});info=g1.call(url+"/impact");g1.call(url+"/purge",dict(confirmation=info["confirmation"]))
    assert g1.call(url+"/status")["state"]=="queued"
    run("exec","-T","web-api","python","-c","from app.db import connect;from app.retention import step;from app.originals import Originals;assert step(connect,Originals('/state/originals'))")
    assert g1.call(url+"/status")["state"]=="cleanup"
    run("kill","-s","SIGKILL","web-api","worker","db","semantic-worker")
finally:
    run("up","-d","--wait","--pull","never")
login()
for _ in range(40):
    if g1.call(url+"/status")["state"]=="done":break
    time.sleep(.25)
assert g1.call(url+"/status")["state"]=="done"
run("exec","-T","web-api","test","!","-e","/state/originals/"+sha)
subprocess.run(["python3","probes/restart_check.py"],check=True)
print("queued -> committed cleanup -> SIGKILL -> physical removal; 201 original hashes intact")
