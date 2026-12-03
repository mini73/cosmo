"""Edit three synthetic Office fixtures through real preview, approval and extraction."""
import io
import json
import time
from pathlib import Path
from urllib.request import Request
from uuid import uuid4
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import g1
from g5_versions import store
from search_g2 import login


def main():
    login()
    for ext,member in (("docx","word/document.xml"),("pptx","ppt/slides/slide1.xml"),("xlsx","xl/worksheets/sheet1.xml")):
        source=sorted(Path("generated").glob("eval-*."+ext))[0]
        with ZipFile(source) as z:
            old=next(n.text for n in ET.fromstring(z.read(member)).findall(".//{*}t") if n.text)
        original=source.read_bytes()
        # Preserve the valid package structure and give this run its own document identity.
        buf=io.BytesIO(original)
        with ZipFile(buf,"a") as z:z.comment=uuid4().hex.encode()
        original=buf.getvalue()
        parent=store(source.name,original)
        new="approved "+uuid4().hex
        req=Request(g1.base+"/api/v1/originals/"+parent+"/office-copy",data=json.dumps(dict(old=old,new=new)).encode(),
                    headers={"Origin":g1.base,"X-CSRF-Token":g1.csrf,"Content-Type":"application/json"})
        with g1.client.open(req) as res: changed=res.read()
        with ZipFile(io.BytesIO(original)) as before, ZipFile(io.BytesIO(changed)) as after:
            assert before.namelist()==after.namelist()
            assert [n for n in before.namelist() if before.read(n)!=after.read(n)]==[member]
        child=store("approved."+ext,changed,parent)
        for _ in range(90):
            row=next(r for r in g1.call("/api/v1/collection")["files"] if r["version"]==child)
            if row["extraction"] in ("ready","partial"):break
            time.sleep(.5)
        result=g1.call(f"/api/v1/extractions/{child}/{row['generation']}")
        assert any(new in b["text"] for b in result["blocks"])
        assert g1.call("/api/v1/originals/"+parent)==original
        print(ext,"one changed XML part, approved copy re-extracted, original preserved")


if __name__=="__main__":main()
