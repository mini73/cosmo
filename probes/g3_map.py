"""Use exclusively with the local G1/G2 synthetic project."""
import json,time
from pathlib import Path
import g1
from search_g2 import login
from g2_flows import enroll

def setup():
    login()
    versions=json.loads(Path("runtime/g2-fixtures.json").read_text())
    for i,version in enumerate(versions):
        endpoint="/api/v1/files/"+version+"/edits"
        row=g1.call(endpoint)
        fields=dict(row["fields"],classification=["학교","개인"] if i==3 else ["학교"],courses=["네트워크 보안"])
        if fields!=row["fields"]:g1.call(endpoint,dict(revision=row["revision"],fields=fields))
    start=g1.call("/api/v1/map");prior={n["id"]:n["position"] for n in start["documents"]}
    ref=enroll("G3 명시 참조.txt","합성 근거 [[U001 lecture.pdf]] 참조. [[존재하지 않는 자료]]".encode())
    for _ in range(60):
        data=g1.call("/api/v1/map");docs=data["documents"];source=next(n for n in docs if n["version"]==ref)
        if source["generation"]:break
        time.sleep(.25)
    assert data["count"]==len({n["id"] for n in docs})
    assert all(prior[n["id"]]==n["position"] for n in docs if n["id"] in prior)
    sample=next(n for n in docs if n["version"]==versions[3])
    assert ["학교","네트워크 보안"] in sample["paths"] and ["개인","네트워크 보안"] in sample["paths"]
    target=next(n for n in docs if n["version"]==versions[0])
    edges=g1.call("/api/v1/map/relations/"+target["id"])["edges"]
    assert any(e["source"]==source["id"] and e["target"]==target["id"] and e["kind"]=="reference" and e["block"]==1 for e in edges)
    g1.call("/api/v1/map/layout/rearrange",{"layout":data["layout"]})
    changed=g1.call("/api/v1/map");assert changed["layout"]!=data["layout"]
    g1.call("/api/v1/map/layout/undo",{"layout":changed["layout"]})
    assert g1.call("/api/v1/map")["documents"]==docs
    print("map",data["count"],"unique sources; multi-membership, stable positions, directed evidence and layout undo passed")

if __name__=="__main__": setup()
