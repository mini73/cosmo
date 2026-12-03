from datetime import date,timedelta
import http.client
import json
import unicodedata
from uuid import UUID
from flask import abort,jsonify,request
from psycopg.types.json import Jsonb
from .retrieval import search_terms,snippet
from .semantic import encode,MODEL

CATALOG="""
WITH ordered AS (SELECT v.*,row_number() OVER(PARTITION BY document_id ORDER BY created DESC,id DESC) AS pos
 FROM original_version v),
catalog AS (
 SELECT v.id AS source,v.document_id,v.pos,coalesce(nullif(a.fields->>'title',''),v.name) AS title,
 lower(substring(v.name from '[.]([^.]+)$')) AS format,v.created,j.status,
 coalesce(a.fields,'{}') AS fields,'file' AS origin,v.name AS provenance,v.created AS stored_at
 FROM ordered v LEFT JOIN annotations a ON a.version=v.id LEFT JOIN extract_job j ON j.version=v.id
 WHERE v.trashed_at IS NULL AND EXISTS(SELECT 1 FROM visible_version active WHERE active.id=v.id) AND (%(derived)s OR NOT EXISTS(SELECT 1 FROM derived_source d WHERE d.version=v.id))
 UNION ALL SELECT l.id,l.id,1,coalesce(nullif(t.title,''),l.url),'html',l.created,
 CASE WHEN t.id IS NULL THEN 'link_only' ELSE 'ready' END,'{}','link',l.url,coalesce(t.created,l.created)
 FROM collected_link l LEFT JOIN LATERAL(SELECT id,title,created FROM link_attempt WHERE link=l.id AND raw IS NOT NULL
 ORDER BY id DESC LIMIT 1)t ON true WHERE l.trashed_at IS NULL),
eligible AS (SELECT * FROM catalog WHERE (pos=1 OR %(history)s)
 AND (%(format)s='' OR format=%(format)s) AND (%(origin)s='' OR origin=%(origin)s)
 AND (%(status)s='' OR status=%(status)s) AND (%(scope)s='' OR source::text=%(scope)s OR document_id::text=%(scope)s)
 AND (%(tag)s='' OR EXISTS (SELECT 1 FROM suggested_label l JOIN extract_job j ON j.version=l.version AND j.generation=l.generation
 WHERE l.version=catalog.source AND l.label=%(tag)s AND NOT coalesce(fields->'excluded','[]') ? l.label)
 OR fields->'classification' ? %(tag)s OR fields->'tags' ? %(tag)s)
 AND (%(axis)s='' OR fields->%(axis)s ? %(label)s OR (%(axis)s='document_kind' AND fields->>'document_kind'=%(label)s))
 AND (NOT %(unclassified)s OR (coalesce(fields->'classification','[]')='[]' AND coalesce(fields->'topics','[]')='[]'
 AND coalesce(fields->'courses','[]')='[]' AND coalesce(fields->'projects','[]')='[]'
 AND NOT EXISTS(SELECT 1 FROM suggested_label l JOIN extract_job j ON j.version=l.version AND j.generation=l.generation WHERE l.version=catalog.source)))
 AND (%(bundle)s='' OR fields->'bundles' ? %(bundle)s)
 AND (%(start)s::date IS NULL OR (CASE WHEN %(date_kind)s='document' THEN (fields->>'document_date')::date
 ELSE (created AT TIME ZONE 'Asia/Seoul')::date END)>=%(start)s::date)
 AND (%(end)s::date IS NULL OR (CASE WHEN %(date_kind)s='document' THEN (fields->>'document_date')::date
 ELSE (created AT TIME ZONE 'Asia/Seoul')::date END)<=%(end)s::date))
"""
LEXICAL=""", matches AS (
 SELECT e.*,p.generation,p.block,p.kind,p.body,p.anchor,
 (CASE WHEN lower(normalize(p.body, NFC)) LIKE %(phrase)s THEN 4 ELSE 0 END +
 (SELECT count(*) FROM unnest(%(patterns)s::text[]) t WHERE lower(normalize(p.body, NFC)) LIKE t)) AS score
 FROM search_passage p JOIN eligible e ON e.source=p.source WHERE lower(normalize(p.body, NFC)) LIKE ANY(%(patterns)s::text[])),
 best AS (SELECT DISTINCT ON(document_id) * FROM matches ORDER BY document_id,score DESC,pos,(kind='body' AND block>0) DESC,block)
 SELECT source,document_id,title,format,origin,generation,block,kind,body,anchor,score,stored_at,status,provenance FROM best
 ORDER BY score DESC,title,source LIMIT 50"""
SEMANTIC=""", ranked AS (
 SELECT DISTINCT ON(e.document_id) e.*,p.generation,p.block,p.body,p.anchor,
 s.embedding <=> %(vector)s::vector AS distance
 FROM eligible e JOIN search_passage p ON p.source=e.source JOIN passage_vector s ON s.epoch=p.epoch
 WHERE s.model=%(model)s AND (s.embedding <=> %(vector)s::vector)<0.65 ORDER BY e.document_id,distance,p.block)
 SELECT source,document_id,title,format,origin,generation,block,'semantic',body,anchor,1-distance,stored_at,status,provenance
 FROM ranked WHERE distance<0.65 ORDER BY distance LIMIT 20"""

def card(row,terms):
    source,doc,title,fmt,origin,gen,block,kind,body,anchor,score,stored_at,status,provenance=row
    return dict(source=str(source),document=str(doc),title=title,format=fmt,origin=origin,
                original_version=str(source) if origin=='file' else None,
                extraction_generation=gen if origin=='file' and gen else None,
                copy_revision=gen if origin=='link' and gen else None,
                stored_at=stored_at.isoformat(),status=status,provenance=provenance,
                generation=gen,block=block,kind=kind,snippet=snippet(body,terms),anchor=anchor,score=float(score))

def pattern(term):
    return "%"+term.replace("\\","\\\\").replace("%","\\%").replace("_","\\_")+"%"

def search(database,args):
    q=args.get("q","").strip()
    if len(q)>500: abort(400)
    terms=search_terms(q)
    params={k:args.get(k,"") for k in ("format","origin","status","scope","tag","bundle","date_kind","axis","label")}
    if params["axis"] not in ("","topics","courses","projects","document_kind"): abort(400)
    params.update(unclassified=args.get("unclassified")=="1",derived=args.get("derived")=="1",history=args.get("history")=="1",start=args.get("start") or None,end=args.get("end") or None)
    try:
        for k in ("start","end"):
            if params[k]: params[k]=date.fromisoformat(params[k])
        if params["start"] and params["end"] and params["start"]>params["end"]: abort(400)
    except ValueError: abort(400)
    params.update(patterns=[pattern(t) for t in terms],phrase=pattern(unicodedata.normalize("NFC",q).lower()))
    exact=[];similar=[];reason=None
    if terms:
        with database() as db:
            exact=[card(r,terms) for r in db.execute(CATALOG+LEXICAL,params)]
        try:
            params.update(vector=json.dumps(encode([q])[0]),model=MODEL)
            with database() as db:
                candidates=[card(r,terms) for r in db.execute(CATALOG+SEMANTIC,params)]
                lag=db.execute("SELECT EXISTS(SELECT 1 FROM search_passage p WHERE p.body<>'' AND NOT EXISTS(SELECT 1 FROM passage_vector s WHERE s.epoch=p.epoch AND s.model=%s))",(MODEL,)).fetchone()[0]
            if lag: reason="일부 자료의 로컬 의미 색인을 준비 중입니다."
            scores={r["document"]:r["score"] for r in candidates}
            exact.sort(key=lambda r:(-r["score"],-scores.get(r["document"],0),r["title"]))
            lexical_ids={r["document"] for r in exact}
            similar=[r for r in candidates if r["document"] not in lexical_ids]
        except (OSError,ValueError,http.client.HTTPException):
            reason="로컬 의미 모델에 연결할 수 없어 단어 검색을 사용합니다."
    if terms and args.get("personal") == "1":
        with database() as db:
            votes = dict(db.execute("""SELECT DISTINCT ON(source) source::text, judgement FROM search_feedback
                WHERE lower(trim(query))=lower(%s) ORDER BY source,id DESC""",(q,)))
        weight = {"correct":1,"wrong":-1}
        exact.sort(key=lambda row: (-row["score"], -weight.get(votes.get(row["source"]),0)))
        similar.sort(key=lambda row: -weight.get(votes.get(row["source"]),0))
    return dict(query=q,terms=terms,results=exact,similar=similar,semantic_limit=reason)

def register_search(app,authorize,database):
    @app.get("/api/v1/search")
    def find():
        authorize()
        return jsonify(search(database,request.args))

    @app.post("/api/v1/search/feedback")
    def feedback():
        authorize()
        data=request.get_json()
        if not isinstance(data,dict) or data.get("judgement") not in ("wrong","correct","undo"): abort(400)
        q=data.get("query")
        if not isinstance(q,str) or not 0<len(q)<=500: abort(400)
        try: source=UUID(str(data.get("source")))
        except ValueError: abort(400)
        with database() as db:
            if not db.execute("SELECT 1 FROM search_passage WHERE source=%s LIMIT 1",(source,)).fetchone(): abort(404)
            if data["judgement"] == "undo":
                db.execute("DELETE FROM search_feedback WHERE lower(trim(query))=lower(trim(%s)) AND source=%s",(q,source))
                return jsonify(saved=False)
            db.execute("INSERT INTO search_feedback(query,source,judgement) VALUES(%s,%s,%s)",(q,source,data["judgement"]))
        return jsonify(saved=True),201
