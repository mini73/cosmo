import hashlib,io,json,socket
from zipfile import ZipFile
from urllib.request import Request
import g1
from search_g2 import login
login()
with g1.client.open(Request(g1.base+"/api/v1/export")) as response:
    with ZipFile(io.BytesIO(response.read())) as z:
        meta=json.loads(z.read("자료.json"));assert z.read("자료.md").decode().startswith("# 결")
        for doc in meta["documents"]:
            assert hashlib.sha256(z.read("originals/"+doc["sha256"])).hexdigest()==doc["sha256"]
        assert set(meta)=={"documents","links","relations"} and len(meta["documents"])>0
        assert all(k in ("자료.json","자료.md") or k.startswith("originals/") for k in z.namelist())
        print(len(meta["documents"]),"exported versions hash-verified; notes, metadata and relations independently readable")
assert not g1.call("/api/v1/assistant/state")["connected"]
with socket.socket(socket.AF_INET6) as sock:
    assert sock.connect_ex(("::1",8765))!=0
print("IPv6 loopback listener absent")
