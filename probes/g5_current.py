"""Run final sources in an existing synthetic Docker container with real PostgreSQL."""
import hashlib
from io import BytesIO
from uuid import uuid4
from zipfile import ZipFile
import sys
from app.web import create_app
from app.db import connect

c=create_app().test_client()
base="http://127.0.0.1:8765"
headers={"Origin":base}
def post(path, **args):
    return c.post(path,base_url=base,headers=headers,**args)
headers["X-CSRF-Token"]=post("/login",json={"password":sys.stdin.read().strip()}).json["csrf"]
def manifest(raw,parent=None):
    k=uuid4().hex
    item=dict(key="item",name="sample.docx",size=len(raw),sha256=hashlib.sha256(raw).hexdigest())
    if parent:item.update(previous=parent,require_current=True)
    assert post("/api/v1/batches",json=dict(key=k,files=[item])).status_code==201
    return "/api/v1/batches/"+k+"/files/item"
def send(path,raw):return post(path,data=raw,content_type="application/octet-stream")

token=uuid4().hex
zipfile=BytesIO()
with ZipFile(zipfile,"w") as z:
    z.writestr("word/document.xml",'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>'+token+'</w:t></w:r></w:p></w:body></w:document>')
original=zipfile.getvalue()
v=send(manifest(original),original).json["version"]
def copy(text):return post("/api/v1/originals/"+v+"/word-copy",json={"old":token,"new":text}).data
good,stale=copy("A"),copy("B")
path=manifest(good,v)
first=send(path,good).json["version"]
assert send(path,good).json["version"]==first
assert send(manifest(stale,v),stale).status_code==409
from pathlib import Path
assert not Path("/state/originals",hashlib.sha256(stale).hexdigest()).exists()
last=send(manifest(original,first),original).json["version"]
assert len({v,first,last})==3
with connect() as db:
    assert db.execute("SELECT count(DISTINCT sha) FROM original_version WHERE id=ANY(%s::uuid[])",([v,first,last],)).fetchone()[0]==2
print("current source: approved versions, retry, old bytes as new revision, no stale blob passed")
