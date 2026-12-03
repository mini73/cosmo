import hashlib
import io
import uuid
from flask import abort,jsonify,request
from psycopg.types.json import Jsonb
from .assistant_api import permitted,state

def readable(db,sources,purpose):
    for source in sources:
        materials = ("text", "image") if source.get("image") else ("text",)
        if not all(permitted(db, source["version"], source["generation"], purpose, material, source.get("background",False)) for material in materials):
            return False
    return True

def saved_summaries(db,version,generation=None):
    reference={"version":str(version)}
    if generation is not None: reference["generation"]=generation
    rows=db.execute("""SELECT created,purpose,sources,answer FROM ai_record
        WHERE purpose='summary' AND sources @> %s ORDER BY created DESC,id DESC""",(Jsonb([reference]),))
    return [{"created":t.isoformat(),"answer":answer} for t,p,inputs,answer in rows if readable(db,inputs,p)]

def register_history(app,authorize,database,originals):
    @app.get("/api/v1/files/<uuid:version>/context")
    def context(version):
        authorize()
        with database() as db:
            candidate=db.execute("SELECT 1 FROM visible_version WHERE id=%s AND trashed_at IS NULL",(version,)).fetchone()
            if not candidate: abort(404)
            source=Jsonb([{"version":str(version)}])
            summaries=saved_summaries(db,version)
            links=db.execute("""SELECT d.version,v.name,a.sources FROM derived_source d JOIN ai_record a ON a.id=d.record
                JOIN visible_version v ON v.id=d.version AND v.trashed_at IS NULL
                WHERE d.version=%s OR a.sources @> %s ORDER BY v.created""",(version,source)).fetchall()
            relations=[]
            for derived,name,sources in links:
                if derived==version:
                    relations.extend({"kind":"생성 근거","version":i["version"],"generation":i["generation"]} for i in sources)
                else:
                    relations.append({"kind":"이 자료를 근거로 저장한 정리문","version":str(derived),"name":name})
        return jsonify(summaries=summaries,relations=relations)
    @app.get("/api/v1/assistant/history")
    def records():
        authorize()
        with database() as db:
            rows=db.execute("SELECT id,created,purpose,question,sources,answer FROM ai_record ORDER BY created DESC").fetchall()
            history=[]
            for i,t,p,q,sources,answer in rows:
                allowed=readable(db,sources,p)
                history.append(dict(id=str(i),created=t.isoformat(),purpose=p,deleted=bool(answer.get("deleted")),question=q if allowed else None,answer=answer if allowed else None))
        return jsonify(records=history)

    @app.post("/api/v1/assistant/history/<uuid:record>/lens")
    def lens_review(record):
        from .planner import save_proposal
        authorize()
        data=request.get_json()
        if not isinstance(data,dict) or any(type(data.get(k)) is not int or data[k]<0 for k in ("part","candidate")):
            abort(400)
        with database() as db:
            state(db)
            row=db.execute("SELECT sources,answer FROM ai_record WHERE id=%s AND purpose='ask'",(record,)).fetchone()
            if not row or len(row[0])!=1 or not readable(db,row[0],"ask"): abort(403)
            source=row[0][0]
            v,g=source["version"],source["generation"]
            if not db.execute("""SELECT 1 FROM planner_source s JOIN extract_job j ON j.version=s.version
                WHERE s.version=%s AND s.allowed AND j.generation=%s AND j.status IN ('ready','partial')
                FOR UPDATE OF s,j""",(v,g)).fetchone():
                return jsonify(error="최신 추출 회차와 자료의 Lens 허용 상태를 확인해 주세요."),409
            answer=row[1]
            if answer.get("prompt_revision")!="schedule-1": abort(422)
            try:
                part=answer["parts"][data["part"]]
            except (IndexError,KeyError): abort(422)
            if part.get("schedule_review_required"): return jsonify(error="충돌하거나 미확인인 일정 근거가 있습니다."),409
            try:
                facts=part["verified_schedules"][data["candidate"]]
            except (IndexError,KeyError): abort(422)
            matches=db.execute("""SELECT id,generation,facts,state FROM proposal
                WHERE version=%s AND generation=%s FOR UPDATE""",(v,g)).fetchall()
            for identifier,_,prior,status in matches:
                if prior.get("schedule_type")!=facts["schedule_type"] and not (
                        facts["schedule_type"]=="시험일" and prior.get("domain")=="공부" and not prior.get("schedule_type")):
                    continue
                prior_dates={d["block"] for d in prior["dates"]}
                new_dates={d["block"] for d in facts["dates"]}
                if not prior_dates.intersection(new_dates): continue
                if not any(a["block"]==b["block"] and (a["quote"] in b["quote"] or b["quote"] in a["quote"])
                        for a in prior.get("evidence",[]) for b in facts["evidence"]): continue
                stamp=lambda f: [(d.get("month"),d.get("day"),d.get("date")) for d in f["dates"]]
                if stamp(prior)!=stamp(facts) or any(prior.get(k)!=facts.get(k) for k in ("start","end","point_time")):
                    return jsonify(error="기존 Lens 후보와 일정 근거가 충돌합니다."),409
                return jsonify(proposal=str(identifier),state=status,source=v,generation=g)
            identifier=save_proposal(db,v,g,"AI 근거 답변",facts)
            actual=db.execute("SELECT generation,state FROM proposal WHERE id=%s",(identifier,)).fetchone()
            if actual[0]!=g: abort(409)
        return jsonify(proposal=str(identifier),state=actual[1],source=v,generation=g),201

    @app.post("/api/v1/assistant/history/<uuid:record>/save")
    def save_record(record):
        authorize()
        data=request.get_json()
        if not isinstance(data,dict) or data.get("format") not in ("summary","table","note"): abort(400)
        with database() as db:
            db.execute("SELECT pg_advisory_xact_lock_shared(901101,1)")
            state(db)
            row=db.execute("SELECT question,purpose,sources,answer FROM ai_record WHERE id=%s",(record,)).fetchone()
            if not row or not readable(db,row[2],row[1]): abort(403)
            lines=["# "+row[0],""] if data["format"]!="table" else ["|내용|근거|","|---|---|"]
            for part in row[3]["parts"]:
                refs=["/static/evidence.html?version="+c["version"]+"&generation="+str(c["generation"])+"#block-"+str(c["block"]) for c in part["citations"]]
                if data["format"]=="table":
                    lines.append("|"+part["text"].replace("|","\\|")+"|"+" ".join(refs)+"|")
                else: lines.extend([part["text"],*refs,""])
            raw="\n".join(lines).encode()
            digest=hashlib.sha256(raw).hexdigest()
            doc,version=uuid.uuid4(),uuid.uuid4()
            db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))",(digest,))
            originals.publish(io.BytesIO(raw),len(raw),digest)
            db.execute("INSERT INTO document VALUES(%s)",(doc,))
            db.execute("""INSERT INTO original_version(id,document_id,sha,name,size) VALUES(%s,%s,%s,%s,%s)""",
                       (version,doc,digest,"AI 정리문.md",len(raw)))
            db.execute("INSERT INTO original_check(sha,state) VALUES(%s,'ready') ON CONFLICT(sha) DO UPDATE SET state='ready'",(digest,))
            db.execute("INSERT INTO derived_source VALUES(%s,%s)",(version,record))
            key=str(version)
            db.execute("INSERT INTO intake_batch(key,manifest) VALUES(%s,%s)",(key,Jsonb([{"key":"generated","name":"AI 정리문.md","size":len(raw),"sha256":digest}])))
            db.execute("INSERT INTO capture(batch,file_key,version,name) VALUES(%s,'generated',%s,'AI 정리문.md')",(key,version))
            db.execute("INSERT INTO extract_job(id,version) VALUES(%s,%s)",(uuid.uuid4(),version))
        return jsonify(version=str(version)),201
