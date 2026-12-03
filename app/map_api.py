from collections import defaultdict
from hashlib import sha256
from flask import abort,jsonify,request
from uuid import UUID
from .answer_history import saved_summaries
from .semantic import MODEL

from .map_rules import coordinate,memberships

SIMILARITY_CALCULATION = MODEL + "/document-mean-1"

def catalog(db):
    rows=db.execute("""WITH latest AS (SELECT DISTINCT ON(document_id) * FROM original_version
        ORDER BY document_id,created DESC,id DESC)
        SELECT v.document_id,v.id,coalesce(nullif(a.fields->>'title',''),v.name),v.name,j.status,
        coalesce((SELECT max(generation) FROM extraction WHERE version=v.id),0),coalesce(a.fields,'{}'),false
        FROM latest v LEFT JOIN annotations a ON a.version=v.id LEFT JOIN extract_job j ON j.version=v.id WHERE trashed_at IS NULL AND EXISTS(SELECT 1 FROM visible_version active WHERE active.id=v.id)
        UNION ALL SELECT l.id,l.id,coalesce(nullif(a.title,''),l.url),'link.html',CASE WHEN a.id IS NULL THEN 'link_only' ELSE 'ready' END,
        coalesce(a.id,0),'{}',true FROM collected_link l LEFT JOIN LATERAL(SELECT id,title FROM link_attempt WHERE link=l.id AND raw IS NOT NULL ORDER BY id DESC LIMIT 1)a ON true WHERE l.trashed_at IS NULL
        ORDER BY 3,1""").fetchall()
    suggestions=defaultdict(list)
    for v,label in db.execute("""SELECT l.version,l.label FROM suggested_label l JOIN extract_job j ON j.version=l.version AND j.generation=l.generation ORDER BY label"""):
        suggestions[str(v)].append(label)
    result=[]
    for doc,v,title,name,status,g,fields,is_link in rows:
        fields=fields.copy()
        labels=[s for s in suggestions[str(v)] if s not in fields.get("excluded",[])]
        if labels:fields["classification"]=list(dict.fromkeys(fields.get("classification",[])+labels))
        result.append(dict(id=str(doc),version=str(v),title=title,format=name.rsplit(".",1)[-1].lower(),status=status,generation=g,
            paths=memberships(fields),link=is_link,excluded=fields.get("excluded",[])))
    return result

def nodes(db):
    result=catalog(db)
    layout=db.execute("SELECT generation,previous FROM map_layout WHERE id=1").fetchone()
    coords={str(n):[x,y,z] for n,x,y,z in db.execute("SELECT node,x,y,z FROM map_position WHERE layout=%s",(layout[0],))}
    for doc in result:
        doc["position"]=coords.get(doc["id"]) or coordinate(doc["id"],layout[0])
    return result,layout

def relation_signature(db,docs):
    versions=sorted((d["version"],d["generation"]) for d in docs if not d["link"])
    # Epochs change when indexed text changes, even within one extraction generation.
    count,last,encoded=db.execute("""SELECT count(*),max(p.epoch),count(v.epoch)
        FROM search_passage p LEFT JOIN passage_vector v ON v.epoch=p.epoch AND v.model=%s
        WHERE p.source=ANY(%s::uuid[]) AND p.body<>''""",(MODEL,[v for v,_ in versions])).fetchone()
    if encoded!=count: return None
    return sha256(repr((SIMILARITY_CALCULATION,versions,count,last)).encode()).hexdigest()

def stored_edges(db,byid,paused,doc=None):
    edges=[]
    for s,t,kind,sv,tv,g,b,why,method,calc in db.execute("""SELECT source,target,kind,source_version,target_version,
        generation,block,reason,method,calculation FROM map_edge WHERE (%s::uuid IS NULL OR source=%s OR target=%s)
        AND (kind<>'similar' OR (NOT %s AND calculation=%s)) ORDER BY kind,reason DESC,source,target""",(doc,doc,doc,paused,SIMILARITY_CALCULATION)):
        s,t=str(s),str(t)
        if s not in byid or t not in byid or byid[s]["version"]!=str(sv) or byid[t]["version"]!=str(tv):continue
        if byid[s]["generation"]!=g and kind in ("reference","similar"):continue
        if t in byid[s]["excluded"] or s in byid[t]["excluded"]:continue
        edges.append(dict(source=s,target=t,kind=kind,reason=why,method=method,version=str(sv),
                          target_version=str(tv),generation=g,block=b,calculation=calc))
    return edges

def register_map(app,authorize,database):
    @app.get("/api/v1/map")
    def map_data():
        authorize()
        with database() as db:docs,layout=nodes(db)
        return jsonify(documents=docs,count=len(docs),layout=layout[0],can_undo=layout[1] is not None)

    @app.get("/api/v1/map/documents/<uuid:doc>/detail")
    def selected_detail(doc):
        authorize()
        try:
            version=UUID(request.args["version"])
            generation=int(request.args["generation"])
            if not 0<=generation<=9223372036854775807: abort(400)
        except (KeyError,ValueError): abort(400)
        with database() as db:
            file=db.execute("""SELECT v.name, j.status, e.result->>'status',
                left((SELECT b->>'text' FROM jsonb_array_elements(e.result->'blocks') b
                      WHERE trim(b->>'text')<>'' LIMIT 1),500),a.fields->>'summary'
                FROM visible_version v LEFT JOIN extract_job j ON j.version=v.id
                LEFT JOIN extraction e ON e.version=v.id AND e.generation=%s
                LEFT JOIN annotations a ON a.version=v.id
                WHERE v.document_id=%s AND v.id=%s AND (%s=0 OR e.version IS NOT NULL)""",
                (generation,doc,version,generation)).fetchone()
            if file:
                _,job,status,excerpt,summary=file
                if not summary and generation:
                    records=saved_summaries(db,version,generation)
                    if records:
                        summary=" ".join(p["text"] for p in records[0]["answer"].get("parts",[]))
                return jsonify(preview=excerpt,summary=summary,status=status or job)
            if doc!=version: abort(404)
            link=db.execute("""SELECT left(a.paragraphs->>0,500) FROM collected_link l
                LEFT JOIN link_attempt a ON a.link=l.id AND a.id=%s AND a.raw IS NOT NULL
                WHERE l.id=%s AND l.trashed_at IS NULL AND (%s=0 OR a.id IS NOT NULL)""",
                (generation,doc,generation)).fetchone()
            if not link: abort(404)
            return jsonify(preview=link[0],summary=None,status="ready" if generation else "link_only")

    @app.post("/api/v1/map/layout/<action>")
    def layout_change(action):
        authorize()
        with database() as db:
            old,previous,seq=db.execute("SELECT generation,previous,sequence FROM map_layout WHERE id=1 FOR UPDATE").fetchone()
            body=request.get_json()
            if not isinstance(body,dict) or type(body.get("layout")) is not int:abort(400)
            if body["layout"]!=old:abort(409)
            if action=="rearrange":
                current=seq+1
                db.execute("SELECT add_map_position(id,%s) FROM (SELECT id FROM document UNION SELECT id FROM collected_link)n",(current,))
                db.execute("UPDATE map_layout SET previous=generation,generation=%s,sequence=%s WHERE id=1",(current,current))
            elif action=="undo" and previous is not None:
                db.execute("SELECT add_map_position(id,%s) FROM (SELECT id FROM document UNION SELECT id FROM collected_link)n",(previous,))
                db.execute("UPDATE map_layout SET generation=previous,previous=NULL WHERE id=1")
            else:abort(409)
        return jsonify(changed=True)

    @app.get("/api/v1/map/relations",defaults={"doc":None})
    @app.get("/api/v1/map/relations/<uuid:doc>")
    def relations(doc):
        authorize()
        with database() as db:
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            # Serialize overlapping map calculations before taking the first data snapshot.
            db.execute("LOCK TABLE map_relation_snapshot IN EXCLUSIVE MODE")
            # Relation lookup needs identity and evidence revision, not layout coordinates or path labels.
            rows=db.execute("""WITH latest AS (SELECT DISTINCT ON(document_id) id,document_id FROM original_version
                ORDER BY document_id,created DESC,id DESC)
                SELECT l.document_id,l.id,coalesce((SELECT max(generation) FROM extraction WHERE version=l.id),0),
                coalesce(a.fields->'excluded','[]'),false FROM latest l JOIN visible_version v ON v.id=l.id
                LEFT JOIN annotations a ON a.version=l.id
                UNION ALL SELECT l.id,l.id,coalesce((SELECT max(id) FROM link_attempt WHERE link=l.id AND raw IS NOT NULL),0),
                '[]',true FROM collected_link l WHERE trashed_at IS NULL""")
            byid={str(i):dict(version=str(v),generation=g,excluded=ex,link=link) for i,v,g,ex,link in rows}
            docs=byid.values()
            if doc and str(doc) not in byid:abort(404)
            paused=db.execute("SELECT paused FROM assistant_settings WHERE id=1").fetchone()[0]
            signature = None if paused else relation_signature(db, docs)
            cached = db.execute("SELECT signature FROM map_relation_snapshot WHERE id=1").fetchone()
            # Incoming and outgoing edges must describe the same corpus on the first detail visit.
            if not paused and (doc is None or not signature or cached != (signature,)):
                versions=[r["version"] for r in docs if not r["link"]]
                db.execute("DELETE FROM map_edge WHERE kind='similar' AND source_version=ANY(%s::uuid[])", (versions,))
                db.execute("""WITH passages AS MATERIALIZED (
                        SELECT p.source,p.generation,p.block,p.kind,v.embedding
                        FROM search_passage p JOIN passage_vector v USING(epoch)
                        WHERE p.source=ANY(%s::uuid[]) AND v.model=%s),
                    profiles AS (SELECT source,coalesce(avg(embedding) FILTER (WHERE kind='body'),avg(embedding)) AS centre
                        FROM passages GROUP BY source),
                    reps AS (SELECT DISTINCT ON(source) * FROM passages
                        ORDER BY source,CASE WHEN kind='body' THEN 0 ELSE 1 END,block,kind)
                    INSERT INTO map_edge
                    SELECT DISTINCT ON(sv.id,tv.id) sv.document_id,tv.document_id,'similar',sv.id,tv.id,q.generation,q.block,
                        '로컬 내용 유사도 추정 '||round(greatest(0,1-(src.centre <=> dst.centre))::numeric,6)::text,
                        '로컬 의미 모델 · 문서 평균',%s
                    FROM reps q JOIN original_version sv ON sv.id=q.source JOIN profiles src ON src.source=q.source
                    CROSS JOIN LATERAL(SELECT p.source,v.embedding <=> q.embedding distance
                        FROM passage_vector v JOIN search_passage p USING(epoch)
                        WHERE v.model=%s AND p.source<>q.source AND p.source=ANY(%s::uuid[])
                        ORDER BY distance LIMIT 12) hit
                    JOIN original_version tv ON tv.id=hit.source JOIN profiles dst ON dst.source=hit.source
                    WHERE hit.distance<0.45 ORDER BY sv.id,tv.id,hit.distance ON CONFLICT DO NOTHING""",
                    (versions,MODEL,SIMILARITY_CALCULATION,MODEL,versions))
                if signature:
                    db.execute("""INSERT INTO map_relation_snapshot(id,signature) VALUES(1,%s)
                        ON CONFLICT(id) DO UPDATE SET signature=excluded.signature""",(signature,))
                else:
                    db.execute("DELETE FROM map_relation_snapshot")
            edges=stored_edges(db,byid,paused,doc)
        return jsonify(edges=edges)
