"""Read frozen questions and query the locally authenticated product."""
import json
from pathlib import Path
from urllib.parse import urlencode
import g1

def login():
    g1.csrf=g1.call("/login",{"password":Path("runtime/part2-test-password").read_text()})["csrf"]

if __name__=="__main__":
    login()
    questions=json.loads(Path("probes/frozen-evaluation.json").read_text())
    hits=exact=0
    for record in questions:
        if not record["file"]: continue
        for key,q in (("question",record["question"]),("code",record["question"][:6])):
            data=g1.call("/api/v1/search?"+urlencode({"q":q}))
            found=any(r["title"]==record["file"] for r in (data["results"]+data["similar"])[:5])
            if key=="question": hits+=int(found)
            else: exact+=int(found)
            if not found: print("miss",key,record["file"])
    print("frozen top five",hits,"/30; exact codes",exact,"/30")
    assert hits>=27 and exact==30
