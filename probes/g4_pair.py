"""Two synthetic projects freshly restored from the same snapshot, no other project may be passed."""
import json,os,subprocess,sys
from pathlib import Path
import g1
from search_g2 import login
def compose(project,*args,**kw):
    return subprocess.run(["docker","compose","-f","compose.yaml","-f","runtime/g4-clock.json","-p",project,"--profile","semantic",*args],check=True,**kw)
def main():
    service={"command":["sh","-ec","python -m app.bootstrap init && exec gunicorn --threads 4 --timeout 180 -b 0.0.0.0:8080 g4_clock:app"],
             "volumes":[str(Path("probes/g4_clock.py").resolve())+":/srv/g4_clock.py:ro"]}
    Path("runtime/g4-clock.json").write_text(json.dumps({"services":{"web-api":service}}))
    pair=json.loads(Path("runtime/g4-pair.json").read_text())
    for suffix in sys.argv[1:] or ["a","b"]:
        assert suffix in ("a","b")
        project=os.environ.get("GYEOL_PAIR_"+suffix.upper(),"gyeol-g4-design-"+suffix)
        assert project.startswith("gyeol-g4-design")
        compose(project,"up","-d","--wait","--pull","never")
        try:
            code=compose(project,"exec","-T","web-api","python","-m","app.bootstrap","setup-code",capture_output=True,text=True)
            g1.call("/setup",dict(code=code.stdout.strip(),password=Path("runtime/part2-test-password").read_text()))
            login()
            for name in ["base","derived"]:
                try:g1.call("/api/v1/originals/"+pair[name])
                except Exception as e:assert getattr(e,"code",None)==410
                else:raise AssertionError("restored a deleted ID")
            assert g1.call("/api/v1/originals/"+pair["shared"])
            assert g1.call("/api/v1/assistant/state")["paused"]
            subprocess.run(["node","probes/g4_design.cjs",suffix],check=True)
            compose(project,"restart","db","web-api","worker")
            compose(project,"up","-d","--wait","--pull","never")
            login();saved=json.loads(Path("runtime/g4-design-"+suffix+".json").read_text())
            items=[i for i in g1.call("/api/v1/planner")["items"] if i["proposal"]==saved["proposal"]]
            assert len(items)==1 and items[0]["id"]==saved["item"] and items[0]["fields"]["date"]==saved["date"]
        finally:compose(project,"stop")
    a,b=[json.loads(Path("runtime/g4-design-"+i+".json").read_text()) for i in "ab"]
    assert all(a[k]==b[k] for k in ("sha","block","date","source"));print("both designs equivalent after restart")
if __name__=="__main__":main()
