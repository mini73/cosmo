"""Verify synthetic corpus via authenticated loopback HTTP. Run only on part2-test."""
import hashlib
import http.cookiejar
import json
import time
import uuid
from collections import Counter
from pathlib import Path
from urllib.request import Request,build_opener,ProxyHandler,HTTPCookieProcessor

base="http://127.0.0.1:8765"
client=build_opener(ProxyHandler({}),HTTPCookieProcessor(http.cookiejar.CookieJar()))
csrf=""
def call(path,body=None,raw=False):
    data=(body if raw else json.dumps(body).encode()) if body is not None else None
    req=Request(base+path,data=data,headers={"Origin":base,"Content-Type":"application/octet-stream" if raw else "application/json","X-CSRF-Token":csrf})
    with client.open(req,timeout=25) as response:
        return response.read() if path.startswith("/api/v1/originals/") else json.load(response)

def check(path,blocks):
    name=path.stem
    text=" ".join(b["text"] for b in blocks)
    if name.startswith(("eval-","tune-")):
        index=int(name.split("-")[1])
        value="Room "+str(1000+index)
        ext=path.suffix.lower()
        if ext in (".png",".jpg",".webp"):
            return value in text and all(len(b["anchor"].get("bbox",[]))==4 for b in blocks)
        keys={".txt":("line",1),".md":("line",1),".html":("paragraph",1),".pdf":("page",1),
              ".doc":("paragraph",1),".docx":("paragraph",1),".ppt":("slide",1),".pptx":("slide",1),
              ".xls":("cell","B1"),".xlsx":("cell","B1"),".csv":("row",2)}
        key,expected=keys[ext]
        return any(value in b["text"] and b["anchor"].get(key)==expected and
            (ext!=".csv" or b["anchor"].get("column")==2) for b in blocks)
    i=name.split("-")[-1]
    if name.startswith("table"):
        return any(b["text"]=="END-"+i and (b["anchor"].get("cell")=="B2" or
            (b["anchor"].get("row"),b["anchor"].get("column"))==(2,2)) for b in blocks)
    if name.startswith("synthetic"):
        return ("합성 문단 GY-"+i in text and any("오른쪽 아래 셀" in b["text"] and "/row/2/cell/2" in str(b["anchor"])
          or ("GY-"+i+"11" in b["text"] and b["anchor"].get("row")==2 and b["anchor"].get("column")==2) for b in blocks))
    if name.startswith("mixed"): return "END-"+i in text and "GY-EDGE-"+i in text
    if name.startswith(("rotated","low")): return "GY-EDGE-"+i in text
    if name.startswith(("scanned","korean")): return "자료검색" in "".join(text.split()) and "TEST" in text
    return False

def main(password=None,root=Path("generated"),output=None):
    global csrf
    csrf=call("/login",{"password":password or Path("runtime/part2-test-password").read_text()})["csrf"]
    manifest=json.loads((root/"complete-manifest.json").read_text())
    uploads=[]
    for start in range(0,len(manifest),100):
        batch="g1-"+uuid.uuid4().hex
        files=[]
        for i,m in enumerate(manifest[start:start+100]):
            f=root/m["path"]
            assert hashlib.sha256(f.read_bytes()).hexdigest()==m["sha256"]
            files.append(dict(key=str(i),name=f.name,size=f.stat().st_size,sha256=m["sha256"],path=m["path"]))
        call("/api/v1/batches",dict(key=batch,files=files))
        for item in files:
            v=call("/api/v1/batches/"+batch+"/files/"+item["key"],(root/item["path"]).read_bytes(),True)["version"]
            assert hashlib.sha256(call("/api/v1/originals/"+v)).hexdigest()==item["sha256"]
            uploads.append((item["path"],v))
    print("uploaded and hash-verified",len(uploads),flush=True)
    if "--reprocess" in __import__("sys").argv:
        for v in {v for _,v in uploads}:
            call("/api/v1/extractions/"+v+"/reprocess",{})
    deadline=time.monotonic()+1200
    while True:
        states={f["version"]:f for f in call("/api/v1/collection")["files"]}
        pending=sum(states[v]["extraction"] in ("queued","running") for _,v in uploads)
        if not pending: break
        if time.monotonic()>deadline: raise RuntimeError(f"{pending} extractions pending")
        time.sleep(2)
    records=[]
    for path,v in uploads:
        g=states[v]["generation"]
        data=call(f"/api/v1/extractions/{v}/{g}")
        records.append(dict(path=path,version=v,generation=g,status=data["status"],gold=check(Path(path),data["blocks"]),
                            omissions=data["omissions"],blocks=len(data["blocks"])))
    output = output or ("runtime/g5-formats.json" if "--part6" in __import__("sys").argv else "runtime/g1-results.json")
    Path(output).write_text(json.dumps(records,ensure_ascii=False,indent=2))
    print("states",dict(Counter(r["status"] for r in records)),"gold",sum(r["gold"] for r in records),"/",len(records))
    for r in records:
        if not r["gold"]: print(r["path"],r["status"],r["omissions"][:1])
    return all(r["gold"] for r in records)

if __name__=="__main__": raise SystemExit(0 if main() else 2)
