"""Synthetic loopback acceptance for optional local intake and planner."""
import hashlib
import io
import time
from urllib.request import Request
import zipfile
from email.message import EmailMessage
from uuid import uuid4

import g1
from search_g2 import login


def main():
    login()
    start = g1.call("/api/v1/assistant/state")["dispatches"]
    marker = uuid4().hex
    mail = EmailMessage()
    mail["Subject"] = "Synthetic " + marker
    mail.set_content("synthetic body")
    mail.add_attachment(b"fixture", maintype="application", subtype="octet-stream", filename="fixture.bin")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("folder/test.txt", "index " + marker)
    files = {"mail.eml":mail.as_bytes(), "archive.zip":buf.getvalue(),
             "captions.vtt":("WEBVTT\n\n00:01.100 --> 00:02.900\n"+marker).encode(),
             "shared.txt":("https://example.invalid/"+marker+"\n\n선택한 원문").encode()}
    domains = {"공부":"강의 핵심: 단어 복습", "업무":"회의 후속: 검토", "개인":"여가 목표: 산책"}
    for domain, text in domains.items():
        files[domain+".txt"] = (text+" "+marker).encode()
    versions = {}
    for name, data in files.items():
        key = uuid4().hex
        item = dict(key="src",name=name,size=len(data),sha256=hashlib.sha256(data).hexdigest(),
                    planner=name[:-4] in domains)
        g1.call("/api/v1/batches",dict(key=key,files=[item]))
        url = f"/api/v1/batches/{key}/files/src"
        v = g1.call(url,data,True)["version"]
        assert g1.call(url,data,True)["version"] == v and g1.call("/api/v1/originals/"+v)==data
        versions[name] = v
    end = time.monotonic()+120
    while time.monotonic()<end:
        rows = {r["version"]:r for r in g1.call("/api/v1/collection")["files"]}
        props = g1.call("/api/v1/planner")["proposals"]
        if all(rows[v]["extraction"]=="ready" for v in versions.values()) and all(
            any(p["version"]==versions[d+".txt"] for p in props) for d in domains): break
        time.sleep(1)
    for name,v in versions.items():
        r = g1.call(f"/api/v1/extractions/{v}/{rows[v]['generation']}")
        assert r["status"]=="ready", (name,r["omissions"])
        if name.endswith((".eml",".zip")):
            index = next(i for i,b in enumerate(r["blocks"],1) if b["anchor"].get("attachment") or b["anchor"].get("member"))
            path = f"/api/v1/extractions/{v}/{rows[v]['generation']}/blocks/{index}/member"
            with g1.client.open(Request(g1.base+path)) as member:
                assert member.read()==(b"fixture" if name.endswith(".eml") else ("index "+marker).encode())
        if name.endswith(".vtt"): assert r["blocks"][0]["anchor"]["start_ms"]==1100
        if name.endswith(".eml"): assert any(b["anchor"].get("attachment")=="fixture.bin" for b in r["blocks"])
        if name.endswith(".zip"): assert any(b["text"]=="index "+marker for b in r["blocks"])
    for domain in domains:
        v = versions[domain+".txt"]
        p, = [p for p in props if p["version"]==v]
        assert p["draft"]["domain"]==domain and p["state"]=="discovered" and not p["draft"]["date"]
        result = g1.call("/api/v1/planner/chat",dict(question="근거",domain=domain,version=v))
        assert result["proposal"]==p["id"]
    assert start==g1.call("/api/v1/assistant/state")["dispatches"]
    print("7 originals round-tripped, 7 real extractions, 3 grounded pending proposals reused in chat, zero AI dispatches")


if __name__ == "__main__":
    main()
