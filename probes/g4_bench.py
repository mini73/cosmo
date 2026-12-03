"""Run in the dedicated gyeol-g4-perf Compose project, never an owner database."""
import hashlib,json,sys,time
from uuid import UUID
from flask import Flask
from app.db import connect,initialize
from app.map_api import register_map
from app.search_api import search
from app.semantic import MODEL

def seed():
    initialize()
    with connect() as db:
        if db.execute("SELECT count(*) FROM original_version").fetchone()[0]:raise ValueError("empty benchmark DB required")
        db.execute("""INSERT INTO document SELECT md5('doc-'||g)::uuid FROM generate_series(1,10000)g""")
        db.execute("""INSERT INTO original_version(id,document_id,name,sha,size) SELECT md5('version-'||g)::uuid,
            md5('doc-'||g)::uuid,'부하 시험 '||g||'.txt',repeat('0',64),0 FROM generate_series(1,10000)g""")
        db.execute("""INSERT INTO extraction SELECT md5('version-'||g)::uuid,1,jsonb_build_object('status','ready','blocks',
            (SELECT jsonb_agg(jsonb_build_object('text','합성 측정문서 '||g||' 위치 '||b||' 코드 bench'||lpad(g::text,5,'0'),
            'anchor',jsonb_build_object('line',b))) FROM generate_series(1,10)b)) FROM generate_series(1,10000)g""")
        db.execute("""INSERT INTO passage_vector SELECT epoch,%s,ARRAY(SELECT (CASE WHEN i=1 THEN 1 ELSE 0 END)::real
            FROM generate_series(1,384)i)::vector FROM search_passage""",(MODEL,))
        db.execute("ANALYZE")
    print("10000 documents and 100000 body chunks with vectors",flush=True)

def measure(label):
    app=Flask(__name__);register_map(app,lambda:None,connect);client=app.test_client()
    samples={"search":[],"map":[],"select":[]}
    for i in (range(int(sys.argv[2]),int(sys.argv[2])+1) if label=="cold" else range(50)):
        # Different documents each time, followed by the repeat measurements in the second run.
        n=1+197*i
        for k in samples:
            tick=time.perf_counter()
            if k=="search":
                result=search(connect,{"q":"bench"+str(n).zfill(5)})
                assert result["results"] and not result["semantic_limit"],result["semantic_limit"]
            else:
                path="/api/v1/map" if k=="map" else "/api/v1/map/relations/"+str(UUID(hashlib.md5(("doc-"+str(n)).encode()).hexdigest()))
                r=client.get(path);assert r.status_code==200
                if k=="map":assert r.json["count"]==10000
            samples[k].append(round(time.perf_counter()-tick,4))
        if i in (0,9,24):print("samples",i+1,flush=True)
    print(json.dumps({"run":label,"seconds":samples,"p95":{k:sorted(v)[int(.95*(len(v)-1)+.5)] for k,v in samples.items()}}),flush=True)
if sys.argv[1]=="seed":seed()
else:measure(sys.argv[1])
