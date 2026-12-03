"""Validate a pinned app image on restored volumes while the previous release stays online."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys

def call(cmd,**kw):return subprocess.run(cmd,check=True,**kw)
def output(cmd):return subprocess.check_output(cmd,text=True).strip()
def main(source,target,image,switch=False):
    if not re.fullmatch("sha256:[a-f0-9]{64}",image):raise ValueError("후보 이미지 ID가 필요합니다.")
    if source==target or not all(re.fullmatch("[a-z][a-z0-9-]{0,48}",n) for n in [source,target]):raise ValueError("프로젝트 이름 오류")
    def compose(project):return ["docker","compose","-p",project,"--profile","semantic"]
    for resource in ("volume","container","network"):
        opts=["-a"] if resource=="container" else []
        if output(["docker",resource,"ls",*opts,"-q","--filter","label=com.docker.compose.project="+target]):
            raise ValueError("기존 Docker 자원이 있는 대상입니다. 새 프로젝트 이름이 필요합니다.")
    old=compose(source);running=output(old+["ps","-q"]).splitlines()
    old_images={}
    for container in running:
        row=json.loads(output(["docker","inspect",container]))[0]
        service=row["Config"]["Labels"]["com.docker.compose.service"]
        output(["docker","image","inspect","--format","{{.Id}}",row["Image"]])
        old_images[service]={"image":row["Image"],"pull_policy":"never"}
    if "web-api" not in old_images:raise ValueError("기존 서비스 실행 필요")
    output(["docker","image","inspect","--format","{{.Id}}",image])
    state=Path("runtime")/target
    state.mkdir(mode=0o700,exist_ok=False)
    oldfile=state/"previous.json";newfile=state/"candidate.json"
    oldfile.write_text(json.dumps({"services":old_images}))
    candidate=dict(old_images)
    for service in ("web-api","worker","maintenance","semantic-worker","url-proxy"):
        if service in candidate:candidate[service]={"image":image,"pull_policy":"never"}
    newfile.write_text(json.dumps({"services":candidate}))
    def pinned(project,config):return compose(project)+["-f","compose.yaml","-f",str(config)]
    original=pinned(source,oldfile);new=pinned(target,newfile)
    switched=False
    clone_created=False
    try:
        if switch:
            # Stop all callers and drain the API before taking the final snapshot.
            call(original+["stop",*[srv for srv in old_images if srv!="db"]])
            call(original+["up","-d","--wait","--no-deps","--pull","never","web-api"])
        point=Path(output(original+["exec","-T","web-api","python","-m","app.recovery","backup"])).name
        (state/"backup-name").write_text(point)
        call([sys.executable,"recover-local.py",source,target,point])
        clone_created=True
        fingerprint="from app.db import connect\nwith connect() as d: print(d.execute('SELECT count(*) FROM planner_item').fetchone()[0])"
        count=output(original+["exec","-T","web-api","python","-c",fingerprint])
        # Validate on copied data before changing the listening service.
        call(new+["run","--rm","--no-deps","-T","web-api","python","-m","app.bootstrap","init"])
        if output(new+["run","--rm","--no-deps","-T","web-api","python","-c",fingerprint])!=count:raise ValueError("승인 항목 건수 불일치")
        if switch:
            call(original+["stop"])
            call(new+["up","-d","--no-build","--wait","--pull","never",*candidate])
            if output(new+["exec","-T","web-api","python","-c",fingerprint])!=count:raise ValueError("전환 후 건수 불일치")
            switched=True
    finally:
        if switch and not switched:
            if clone_created:call(new+["stop"])
            call(original+["up","-d","--no-build","--wait","--pull","never",*old_images])
    print("후보 이행·건수 검증 완료. 기존 이미지는 "+str(oldfile)+"에 고정했습니다.")
if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    for key in ("source","target","image"):cli.add_argument(key)
    cli.add_argument("--switch",action="store_true",help="쓰기를 정지하고 검증한 복구 프로젝트로 전환")
    main(**vars(cli.parse_args()))
