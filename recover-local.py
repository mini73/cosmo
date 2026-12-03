"""Restore a local backup into a brand new Compose project; leave the source online."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

def run(*args):return subprocess.check_output(args,text=True).strip()
def clone(source,target,snapshot):
    if source==target or not all(re.fullmatch("[a-z][a-z0-9-]{0,48}",n) for n in [source,target]):raise ValueError("서로 다른 프로젝트 이름이 필요합니다.")
    if not re.fullmatch(r"(manual-[a-f0-9-]{36}|daily-\d{4}-\d\d-\d\d)",snapshot):raise ValueError("백업 이름을 확인해 주세요.")
    os.chdir(Path(__file__).resolve().parent)
    for resource in ("volume","container"):
        opts=["-a"] if resource=="container" else []
        if run("docker",resource,"ls",*opts,"-q","--filter","label=com.docker.compose.project="+target):
            raise ValueError("대상 프로젝트에 기존 자원이 있습니다. 새 이름이 필요합니다.")
    old=["docker","compose","-p",source];new=["docker","compose","-p",target]
    owner=run(*old,"ps","-q","web-api")
    image=run("docker","inspect","--format","{{.Image}}",owner)
    db_image=run("docker","inspect","--format","{{.Image}}",run(*old,"ps","-q","db"))
    state=next(m["Name"] for m in json.loads(run("docker","inspect","--format","{{json .Mounts}}",owner)) if m["Destination"]=="/state")
    with tempfile.TemporaryDirectory() as tmp:
        config=Path(tmp)/"pinned.json"
        config.write_text(json.dumps({"services":{"web-api":{"image":image,"pull_policy":"never"},"db":{"image":db_image,"pull_policy":"never"}}}))
        new+=["-f","compose.yaml","-f",str(config)]
        ledger=Path(tmp)/"deletions.json"
        ledger.write_text(run(*old,"exec","-T","web-api","python","-m","app.recovery","ledger"))
        run(*new,"up","-d","--pull","never","--wait","db")
        run(*new,"run","--rm","-T","--no-deps","-v",state+":/previous:ro","-v",str(ledger)+":/ledger.json:ro","web-api",
            "python","-m","app.recovery","restore","/previous/backups/"+snapshot,"/ledger.json")
    print(target+" · 새 DB·원본 복원 완료. 소유자 등록과 AI 재인증 필요.")
if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    for a in ["source","target","snapshot"]:cli.add_argument(a)
    clone(**vars(cli.parse_args()))
