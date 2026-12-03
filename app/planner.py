import hashlib
import json
from datetime import datetime
from uuid import UUID,uuid4
from zoneinfo import ZoneInfo
from flask import abort,jsonify,request
from psycopg.types.json import Jsonb
from .planner_rules import DOMAINS,reference_entries,review_references,validated_item,meeting_references,needs_confirmed_date

from .schedule_context import schedule_proposals


def fingerprint(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,ensure_ascii=False,separators=(",",":")).encode()).hexdigest()

def save_proposal(db,v,g,origin,facts):
    kind = facts.get("kind", "deadline" if facts["source_date"] else "task")
    if facts.get("schedule_type","").endswith("마감"):
        kind = "deadline"
    draft=validated_item(dict(title=facts["title"],domain=facts.get("domain","과제"),kind=kind,
                              date=facts["source_date"],start=facts.get("start"),end=facts.get("end"),
                              checks=facts["checks"]), pending_year=needs_confirmed_date(facts))
    proposal=db.execute("""INSERT INTO proposal(id,version,generation,fingerprint,origin,facts,draft) VALUES(%s,%s,%s,%s,%s,%s,%s)
        ON CONFLICT(version,fingerprint) DO UPDATE SET fingerprint=proposal.fingerprint RETURNING id""",
        (uuid4(),v,g,fingerprint(facts),origin,Jsonb(facts),Jsonb(draft))).fetchone()[0]
    return proposal


def discover(db,v,origin):
    row=db.execute("""SELECT e.generation,e.result FROM planner_source s JOIN visible_version v ON v.id=s.version
        JOIN extraction e ON e.version=v.id WHERE s.version=%s AND s.allowed AND v.trashed_at IS NULL
        AND e.result->>'status' IN ('ready','partial') ORDER BY generation DESC LIMIT 1 FOR UPDATE OF s""",(v,)).fetchone()
    if not row:return None
    g,result=row
    db.execute("UPDATE planner_source SET last_generation=%s WHERE version=%s",(g,v))
    first = None
    for facts in schedule_proposals(result.get("blocks",[])):
        proposal=save_proposal(db,v,g,origin,facts)
        if first is None:
            first = proposal
    return first

def pending(db):
    row=db.execute("""SELECT s.version FROM planner_source s JOIN visible_version v ON v.id=s.version
        WHERE s.allowed AND v.trashed_at IS NULL AND EXISTS(SELECT 1 FROM extraction e WHERE e.version=s.version
        AND e.generation>s.last_generation AND e.result->>'status' IN ('ready','partial')) LIMIT 1 FOR UPDATE OF s SKIP LOCKED""").fetchone()
    if row: discover(db,row[0],"문서 처리")

def uid(value):
    try:return UUID(str(value))
    except ValueError:abort(400)

def actions(db,key,body):
    digest=fingerprint(body)
    db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,441))",(str(key),))
    row=db.execute("SELECT fingerprint,item FROM planner_action WHERE key=%s",(key,)).fetchone()
    if row and row[0]!=digest:abort(409,description="같은 요청 키의 내용이 다릅니다.")
    return digest,row[1] if row else None

def overlaps(db,fields,other=None):
    if not fields["start"]:return []
    db.execute("SELECT pg_advisory_xact_lock(441,1)")
    return [dict(id=str(i),revision=r,title=t) for i,r,t in db.execute("""SELECT id,revision,fields->>'title' FROM planner_item
        WHERE NOT removed AND id IS DISTINCT FROM %s AND fields->>'date'=%s AND fields->>'start'<%s
        AND fields->>'end'>%s ORDER BY id""",(other,fields["date"],fields["end"],fields["start"]))]

def collision(db,fields,data,other=None):
    hits=overlaps(db,fields,other)
    token=fingerprint([fields,hits])
    if hits and token!=data.get("overlap_confirmation"):
        return jsonify(error="같은 시간에 일정이 있습니다.",overlaps=hits,confirmation=token),409

def attach_references(db,props):
    # Read only the cited blocks, including for proposals saved before this UI.
    locators = {(p["version"], p["generation"], entry["block"]) for p in props
                for entry in (reference_entries(p["facts"]))
                if type(entry.get("block")) is int and 0 < entry["block"] <= 2147483647}
    blocks = {}
    if locators:
        rows = db.execute("""SELECT k.v,k.g,k.n,e.result->'blocks'->(k.n-1)
            FROM unnest(%s::uuid[],%s::integer[],%s::integer[]) k(v,g,n)
            JOIN extraction e ON e.version=k.v AND e.generation=k.g""",
            tuple(list(column) for column in zip(*locators)))
        blocks = {(str(v), g, n): block for v, g, n, block in rows}
    for p in props:
        p["needs_confirmed_date"] = needs_confirmed_date(p["facts"])
        if (p.get("state")!="approved" and p["needs_confirmed_date"] and
                p["facts"].get("schedule_type","").endswith("마감") and p.get("draft",{}).get("kind")=="task"):
            p["draft"]["kind"]="deadline"
        p["references"] = review_references(p["facts"],
            lambda n: blocks.get((p["version"], p["generation"], n)))

def register_planner(app,authorize,database,today=None):
    if today is None:today=lambda:datetime.now(ZoneInfo("Asia/Seoul")).date()
    @app.get("/api/v1/planner")
    def overview():
        authorize()
        with database() as db:
            props=[dict(id=str(i),version=str(v),generation=g,origin=o,facts=f,draft=d,state=s,revision=r,item_removed=removed)
                for i,v,g,o,f,d,s,r,removed in db.execute("""SELECT p.id,p.version,p.generation,p.origin,p.facts,p.draft,p.state,p.revision,EXISTS(SELECT 1 FROM planner_item i WHERE i.proposal=p.id AND i.removed) FROM proposal p
                JOIN planner_source ps ON ps.version=p.version AND ps.allowed JOIN visible_version v ON v.id=p.version
                WHERE v.trashed_at IS NULL ORDER BY p.created DESC""")]
            attach_references(db,props)
            items=[dict(id=str(i),proposal=str(p) if p else None,fields=f,revision=r,source_deleted=deleted) for i,p,f,r,deleted in db.execute(
                """SELECT i.id,i.proposal,i.fields,i.revision,i.proposal IS NOT NULL AND p.version IS NULL
                FROM planner_item i LEFT JOIN proposal p ON p.id=i.proposal WHERE NOT i.removed ORDER BY i.created""")]
            chat=[dict(domain=d,question=q,response=a,proposal=str(p) if p else None,created=t.isoformat()) for d,q,a,p,t in db.execute(
                """SELECT domain,question,response,proposal,created FROM planner_chat c WHERE proposal IS NULL OR EXISTS(
                SELECT 1 FROM proposal p JOIN planner_source ps ON ps.version=p.version AND ps.allowed JOIN visible_version v ON v.id=p.version
                WHERE p.id=c.proposal AND v.trashed_at IS NULL) ORDER BY id""")]
            sources=[dict(version=str(v),title=t,allowed=bool(a),processing=bool(waiting)) for v,t,a,waiting in db.execute("""SELECT v.id,coalesce(nullif(n.fields->>'title',''),v.name),s.allowed,
                s.allowed AND j.status IN ('queued','running','ready','partial') AND coalesce(s.last_generation,0)<j.generation
                FROM visible_version v LEFT JOIN extract_job j ON j.version=v.id LEFT JOIN planner_source s ON s.version=v.id LEFT JOIN annotations n ON n.version=v.id
                WHERE v.trashed_at IS NULL ORDER BY 2""")]
        for proposal in props:
            proposal["related"] = meeting_references(proposal["facts"],proposal["version"],sources)
        return jsonify(proposals=props,items=items,chat=chat,sources=sources,today=today().isoformat())

    @app.get("/api/v1/planner/sources/<uuid:v>/<int:g>/review-context")
    def review_context(v,g):
        authorize()
        with database() as db:
            row=db.execute("""SELECT v.name, ARRAY(
                SELECT p.draft->>'title' FROM proposal p JOIN planner_source s ON s.version=p.version
                WHERE s.allowed AND p.version=v.id AND p.generation=%s AND p.state='discovered'
                ORDER BY p.created,p.id),
                CASE WHEN NOT coalesce(ps.allowed,false) THEN 'disabled'
                     WHEN e.result->>'status' IN ('ready','partial') AND ps.last_generation >= %s THEN 'ready'
                     WHEN j.generation=%s AND j.status IN ('queued','running','ready','partial') THEN 'processing'
                     ELSE 'unavailable' END
                FROM visible_version v LEFT JOIN planner_source ps ON ps.version=v.id
                LEFT JOIN extract_job j ON j.version=v.id
                LEFT JOIN extraction e ON e.version=v.id AND e.generation=%s
                WHERE v.id=%s AND v.trashed_at IS NULL""",(g,g,g,g,v)).fetchone()
            if not row:abort(404)
        return jsonify(name=row[0],pending=row[1],status=row[2])

    @app.post("/api/v1/planner/sources/<uuid:v>")
    def permit(v):
        authorize();data=request.get_json()
        if not isinstance(data,dict) or type(data.get("allowed")) is not bool:abort(400)
        with database() as db:
            if not db.execute("SELECT 1 FROM visible_version WHERE id=%s AND trashed_at IS NULL",(v,)).fetchone():abort(404)
            db.execute("""INSERT INTO planner_source(version,allowed) VALUES(%s,%s) ON CONFLICT(version)
                DO UPDATE SET allowed=excluded.allowed,last_generation=0""",(v,data["allowed"]))
            p=discover(db,v,"문서 처리") if data["allowed"] else None
        return jsonify(proposal=str(p) if p else None)

    @app.post("/api/v1/planner/chat")
    def chat():
        authorize();data=request.get_json()
        if not isinstance(data,dict):abort(400)
        q=data.get("question");domain=data.get("domain");v=data.get("version")
        if not isinstance(q,str) or not 0<len(q.strip())<=2000 or domain not in DOMAINS:abort(400)
        with database() as db:
            p=discover(db,uid(v),"질문") if v else None
            confirmed=db.execute("""SELECT fields->>'title' FROM planner_item WHERE NOT removed AND fields->>'domain'=%s
                AND fields->>'done'='false' ORDER BY fields->>'date' NULLS LAST,created LIMIT 1""",(domain,)).fetchone()
            if p:
                facts=db.execute("SELECT facts FROM proposal WHERE id=%s",(p,)).fetchone()[0]
                response="확인한 원문 · "+facts["evidence"][0]["quote"]
                if "이해" in q:response+="\n이해 확인 · 원문에서 요구한 행동은 무엇인가요?"
            else:response="선택한 허용 자료에서 제안 근거를 찾지 못했습니다."
            if "우선" in q:response+="\n확정된 우선 항목 · "+(confirmed[0] if confirmed else "없음")
            db.execute("INSERT INTO planner_chat(domain,question,response,proposal) VALUES(%s,%s,%s,%s)",(domain,q,response,p))
        return jsonify(response=response,proposal=str(p) if p else None,method="로컬 원문 확인")

    @app.get("/api/v1/planner/proposals/<uuid:p>/actions/<uuid:key>")
    def approval_receipt(p,key):
        authorize()
        with database() as db:
            row=db.execute("""SELECT a.item FROM planner_action a JOIN planner_item i ON i.id=a.item
                WHERE a.key=%s AND i.proposal=%s""",(key,p)).fetchone()
        return jsonify(item=str(row[0]) if row else None)

    @app.post("/api/v1/planner/proposals/<uuid:p>/<action>")
    def proposal_action(p,action):
        authorize();data=request.get_json()
        if not isinstance(data,dict) or type(data.get("revision")) is not int:abort(400)
        with database() as db:
            if action=="approve":
                key=uid(data.get("key"));digest,existing=actions(db,key,[str(p),data])
                if existing:return jsonify(item=str(existing))
            row=db.execute("""SELECT p.state,p.revision,p.facts,p.draft FROM proposal p JOIN planner_source s ON s.version=p.version AND s.allowed
                JOIN visible_version v ON v.id=p.version AND v.trashed_at IS NULL WHERE p.id=%s FOR UPDATE OF p,s""",(p,)).fetchone()
            if not row:abort(404)
            status,rev,facts,draft=row
            if status=="approved" and action=="approve":
                try: fields=validated_item(data.get("fields"))
                except ValueError as e: return jsonify(error=str(e)),400
                item,confirmed,approved_revision=db.execute("""SELECT i.id,a.confirmed,a.revision
                    FROM planner_item i LEFT JOIN planner_approval a ON a.item=i.id
                    WHERE i.proposal=%s""",(p,)).fetchone()
                if approved_revision is None:
                    # Legacy records keep the approval snapshot on the proposal itself.
                    approved_revision,confirmed=rev-1,draft
                if data["revision"]!=approved_revision:
                    return jsonify(error="승인 당시의 제안 버전과 다릅니다.",reason="stale_proposal",item=str(item)),409
                if fields!=confirmed:
                    return jsonify(error="다른 내용으로 이미 승인된 제안입니다.",reason="already_approved",item=str(item)),409
                db.execute("INSERT INTO planner_action VALUES(%s,%s,%s)",(key,digest,item))
                return jsonify(item=str(item))
            if rev!=data["revision"] or status=="approved":
                return jsonify(error="다른 창에서 제안 상태가 변경되었습니다.",reason="stale_proposal"),409
            if action=="approve":
                if status!="discovered":abort(409)
                try:fields=validated_item(data.get("fields"))
                except ValueError as e:return jsonify(error=str(e)),400
                if needs_confirmed_date(facts) and not fields["date"]:
                    return jsonify(error="원문에 연도가 없습니다. 확정 날짜를 입력해 주세요."),400
                conflict=collision(db,fields,data)
                if conflict:return conflict
                item=uuid4()
                db.execute("INSERT INTO planner_item(id,proposal,fields) VALUES(%s,%s,%s)",(item,p,Jsonb(fields)))
                db.execute("INSERT INTO planner_approval(proposal,item,revision,confirmed) VALUES(%s,%s,%s,%s)",(p,item,rev,Jsonb(fields)))
                db.execute("INSERT INTO planner_action VALUES(%s,%s,%s)",(key,digest,item))
                db.execute("UPDATE proposal SET state='approved',draft=%s,revision=revision+1 WHERE id=%s",(Jsonb(fields),p))
                return jsonify(item=str(item)),201
            state={"hold":"held","reject":"rejected","revisit":"discovered"}.get(action)
            if not state:abort(404)
            db.execute("UPDATE proposal SET state=%s,revision=revision+1 WHERE id=%s",(state,p))
        return jsonify(state=state)

    @app.post("/api/v1/planner/items")
    def manual_item():
        authorize();data=request.get_json()
        if not isinstance(data,dict):abort(400)
        try:fields=validated_item(data.get("fields"))
        except ValueError as e:return jsonify(error=str(e)),400
        key=uid(data.get("key"))
        with database() as db:
            digest,existing=actions(db,key,["manual",fields])
            if existing:return jsonify(item=str(existing))
            conflict=collision(db,fields,data)
            if conflict:return conflict
            item=uuid4()
            db.execute("INSERT INTO planner_item(id,fields) VALUES(%s,%s)",(item,Jsonb(fields)))
            db.execute("INSERT INTO planner_action VALUES(%s,%s,%s)",(key,digest,item))
        return jsonify(item=str(item)),201

    @app.post("/api/v1/planner/items/<uuid:item>/<action>")
    def update_item(item,action):
        authorize();data=request.get_json()
        if not isinstance(data,dict) or type(data.get("revision")) is not int:abort(400)
        with database() as db:
            db.execute("SELECT pg_advisory_xact_lock(441,1)")
            row=db.execute("SELECT revision,proposal FROM planner_item WHERE id=%s AND NOT removed FOR UPDATE",(item,)).fetchone()
            if not row:abort(404)
            if row[0]!=data["revision"]:abort(409)
            if action=="remove":
                db.execute("UPDATE planner_item SET removed=true,revision=revision+1 WHERE id=%s",(item,))
            elif action=="edit":
                try:fields=validated_item(data.get("fields"))
                except ValueError as e:return jsonify(error=str(e)),400
                conflict=collision(db,fields,data,item)
                if conflict:return conflict
                db.execute("UPDATE planner_item SET fields=%s,revision=revision+1 WHERE id=%s",(Jsonb(fields),item))
            else:abort(400)
        return jsonify(changed=True)
