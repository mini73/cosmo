"""Run one Part 4 acceptance group on a new synthetic stack; never use the owner project."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.request import urlopen
from uuid import UUID

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import g1


def until(check):
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        try:
            if check():
                return
        except OSError:
            pass
        time.sleep(.25)
    raise TimeoutError("Isolated service did not become ready")


def run(group, output):
    output.mkdir(parents=True, exist_ok=True)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
    name="cosmo-p4-"+secrets.token_hex(8)
    password=secrets.token_urlsafe(28)
    env=dict(os.environ,TRIAL_PORT=str(port),TRIAL_DB_PASSWORD=secrets.token_urlsafe(32))
    files=[HERE.parent/"v7_part1/compose.yaml",HERE.parent/"v7_part2/compose.yaml",HERE/"compose.yaml"]
    def compose(*args,capture=False):
        command=["docker","compose","-p",name]
        for f in files: command.extend(["-f",str(f)])
        return subprocess.run(command+list(args),env=env,check=True,text=True,
                              stdout=subprocess.PIPE if capture else None).stdout
    def product(*args,capture=False):
        return compose("exec","-T","product",*args,capture=capture)
    g1.base=f"http://127.0.0.1:{port}"
    def listening():
        with urlopen(g1.base,timeout=2) as response:
            return response.status==200
    driver=None
    try:
        compose("up","-d","--pull","never",*(["encoder","product"] if group in ("perf","interaction") else ["product"]))
        until(listening)
        binding=compose("port","product","8080",capture=True).strip()
        assert binding==f"127.0.0.1:{port}", binding
        code=product("python","-m","app.bootstrap","setup-code",capture=True).strip()
        g1.call("/setup",dict(code=code,password=password))
        g1.call("/login",dict(password=password))
        if group in ("perf","interaction"):
            product("python","/checks/g4_bench.py","seed")
            product("python","-c","from app.db import connect; c=connect(); "
                    "assert c.execute('SELECT count(*) FROM document').fetchone()==(10000,); "
                    "assert c.execute(\"SELECT count(*) FROM search_passage WHERE kind='body'\").fetchone()==(100000,)")
            def wait_services():
                # Wait for listeners without warming the query or the encoder inference.
                product("python","-c", """
import socket,time,psycopg
from app.db import connect
for attempt in range(90):
    try:
        connect().close()
        socket.create_connection(('encoder',8060),1).close()
        break
    except (OSError,psycopg.OperationalError):
        time.sleep(.25)
else:
    raise TimeoutError('benchmark services')
""", capture=True)
            def sample(i):
                n=1+197*i
                doc=str(UUID(hashlib.md5(f"doc-{n}".encode()).hexdigest()))
                version=str(UUID(hashlib.md5(f"version-{n}".encode()).hexdigest()))
                start=time.perf_counter()
                hit=g1.call("/api/v1/search?q=bench"+str(n).zfill(5))
                search=time.perf_counter()-start
                assert hit["results"] and not hit["semantic_limit"]
                start=time.perf_counter()
                data=g1.call("/api/v1/map")
                map_time=time.perf_counter()-start
                assert data["count"]==10000
                start=time.perf_counter()
                with ThreadPoolExecutor(max_workers=2) as pool:
                    detail=pool.submit(g1.call,f"/api/v1/map/documents/{doc}/detail?version={version}&generation=1")
                    edges=pool.submit(g1.call,f"/api/v1/map/relations/{doc}")
                    assert detail.result()["preview"] and "edges" in edges.result()
                return dict(search=round(search,4),map=round(map_time,4),select=round(time.perf_counter()-start,4))
            if group=="interaction":
                jar=next(h.cookiejar for h in g1.client.handlers if hasattr(h,"cookiejar"))
                cookie=next(c.value for c in jar if c.name=="gyeol_session")
                driver=subprocess.Popen(["node",str(HERE/"interaction.cjs"),g1.base],
                    env=dict(env,TRIAL_SESSION=cookie),stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
                def interaction(i,mode):
                    driver.stdin.write(json.dumps(dict(i=i,mode=mode))+"\n");driver.stdin.flush()
                    return json.loads(driver.stdout.readline())
            filename="interaction.jsonl" if driver else "latency.jsonl"
            with (output/filename).open("w") as stream:
                for mode in ("warm","cold"):
                    if mode=="warm":
                        wait_services()
                        if driver: interaction(0,mode)
                        else: sample(0)
                    for i in range(50):
                        if mode=="cold":
                            compose("restart","-t","2","db","encoder",capture=True)
                            wait_services()
                        row=interaction(i,mode) if driver else sample(i)
                        print(json.dumps(dict(mode=mode,sample=i+1,**row)),file=stream,flush=True)
                        if (i+1)%10==0: print(mode,i+1,row,flush=True)
            records=[json.loads(line) for line in (output/filename).read_text().splitlines()]
            for mode in ("warm","cold"):
                samples=[r for r in records if r["mode"]==mode]
                assert len(samples)==50
                for metric,limit in (("search",2),("map",3),("select",1)):
                    p95=sorted(r[metric] for r in samples)[47]
                    print(mode,metric,"p95",round(p95,3))
                    assert p95<=limit,(mode,metric,p95,limit)
        elif group=="network":
            import errno
            import re
            report={"listener":"127.0.0.1","published_ports":1,"loopback_http":200}
            services=compose("ps","--format","json",capture=True)
            bindings=[(s["Service"],p["URL"]) for line in services.splitlines()
                      for s in [json.loads(line)] for p in (s.get("Publishers") or []) if p["PublishedPort"]]
            assert bindings==[("product","127.0.0.1")],bindings
            # Only the current Mac's own interface and this trial's random port.
            interfaces=subprocess.check_output(["ifconfig","-a"],text=True)
            for block in re.split(r"\n(?=[^\s])",interfaces):
                interface=block.split(":")[0]
                address=re.search(r"\binet (\d+\.\d+\.\d+\.\d+) ",block)
                if not re.fullmatch("en[0-9]+",interface) or not address: continue
                ip=address.group(1)
                with socket.socket() as probe:
                    probe.settimeout(2)
                    result=probe.connect_ex((ip,port))
                report["same_mac_interface"]=interface
                report["same_mac_tcp"]=errno.errorcode.get(result,str(result))
                if result==0:
                    from urllib.request import build_opener, ProxyHandler
                    from urllib.error import HTTPError
                    try:
                        with build_opener(ProxyHandler({})).open(f"http://{ip}:{port}/",timeout=2) as reply:
                            report["same_mac_http"]=reply.status
                    except HTTPError as exc:
                        report["same_mac_http"]=exc.code
                break
            (output/"loopback.json").write_text(json.dumps(report,indent=2)+"\n")
            print(report)
            assert report.get("same_mac_tcp")!="0","trial listener accepted a LAN-address connection"
        elif group=="ui":
            seed=json.loads(product("python","/checks/v7_part2/seed.py",capture=True))
            product("python","-c","from app.db import connect; c=connect(); "
                    "c.execute(\"UPDATE proposal SET draft=draft || jsonb_build_object('date','2026-12-04') WHERE state='discovered'\"); "
                    "c.execute(\"INSERT INTO planner_item(id,fields) SELECT gen_random_uuid(),draft FROM proposal LIMIT 1\");c.commit()")
            with tempfile.TemporaryDirectory() as tmp:
                args=Path(tmp)/"input"
                args.write_text(json.dumps(dict(base=g1.base,password=password,seed=seed)))
                args.chmod(0o600)
                subprocess.run(["node",str(HERE/"screens.cjs"),str(args),str(output)],env=env,check=True)
        elif group=="gpu":
            subprocess.run(["node",str(HERE/"gpu.cjs"),g1.base,str(output)],env=env,check=True)
        elif group=="restore":
            with tempfile.TemporaryDirectory() as tmp:
                transfer=Path(tmp)/"package"
                product("python","/checks/v7_part4/recovery.py","make")
                compose("cp","product:/tmp/package",str(transfer))
                key=Path(tmp)/"key"
                compose("cp","product:/tmp/key",str(key))
                # A second project supplies both a blank DB volume and a blank state mount.
                saved=name
                for version in ("current","legacy","incomplete"):
                    name="cosmo-p4-restore-"+secrets.token_hex(8)
                    try:
                        compose("up","--wait","-d","--pull","never","db")
                        cmd=["run","--rm","--no-deps","-T","-v",f"{transfer}:/transfer:ro","-v",f"{key}:/trial-key:ro","product",
                             "python","/checks/v7_part4/recovery.py","verify",version]
                        compose(*cmd)
                    finally:
                        try: compose("down","-v")
                        finally: name=saved
    finally:
        try:
            if driver:
                driver.stdin.close()
                driver.wait(timeout=40)
        finally:
            compose("down","-v")


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("group",choices=["ui","gpu","restore","perf","interaction","network"])
    cli.add_argument("output",type=Path)
    args=cli.parse_args()
    run(args.group,args.output.resolve())
