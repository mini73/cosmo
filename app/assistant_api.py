"""Production has no remote sender until subscription and cost controls are verified."""
import hashlib
import json
import time
from threading import Thread
from .classification import label_policy, store_labels
from .analysis_plan import call_limit, normalize_answer, summary_focus, table_positions, verified_schedules
from uuid import UUID,uuid4
from flask import abort,jsonify,request
from psycopg.types.json import Jsonb
from .retrieval import supported_part
from .lens_sender import AuthenticationExpired, DispatchDenied, LensSender, QuotaLimit, original_image, model_request

BLOCKED="ChatGPT 구독의 추가 비용 차단이 미검증이어서 AI 전송을 보류했습니다."
PURPOSES={"ask","summary","classify"}


def version_id(value):
    try: return UUID(str(value))
    except ValueError: abort(400)

def permitted(db,source,generation,purpose,material,background=False):
    # A saved answer inherits the denial of any of its underlying source versions.
    return db.execute("""WITH RECURSIVE inputs(version,generation,needs_image) AS (
        VALUES(%s::uuid,%s::integer,false) UNION
        SELECT (item->>'version')::uuid,(item->>'generation')::integer,coalesce((item->>'image')::boolean,false) FROM inputs i
        JOIN derived_source d ON d.version=i.version JOIN ai_record a ON a.id=d.record,
        LATERAL jsonb_array_elements(a.sources) item)
        SELECT NOT EXISTS(SELECT 1 FROM inputs i WHERE NOT EXISTS(
            SELECT 1 FROM ai_permission p JOIN original_version v ON v.id=p.version
            WHERE p.version=i.version AND p.generation=i.generation AND p.purpose=%s
            AND p.material=%s AND p.background=%s AND p.allowed AND v.trashed_at IS NULL)
            OR (i.needs_image AND NOT EXISTS (SELECT 1 FROM ai_permission im WHERE im.version=i.version
                AND im.generation=i.generation AND im.purpose=%s AND im.background=%s AND im.material='image' AND im.allowed)))""",
        (source,generation,purpose,material,background,purpose,background)).fetchone()[0]

def state(db):
    return db.execute("SELECT paused,policy_revision FROM assistant_settings WHERE id=1 FOR UPDATE").fetchone()

def classification_candidates(db, version, background):
    """Share reusable vocabulary, without sampling text or suggestions from other documents."""
    aliases = dict(db.execute("SELECT alias,canonical FROM tag_alias ORDER BY alias"))
    groups = {}
    for alias, canonical in aliases.items():
        groups.setdefault(canonical, []).append(alias)
    # Other documents contribute confirmed names only when their latest extraction
    # has classification consent. Derived documents have additional inherited restrictions.
    rows = db.execute("""SELECT a.version,a.fields FROM annotations a
        JOIN original_version v ON v.id=a.version AND v.trashed_at IS NULL
        WHERE a.version=%s OR (NOT EXISTS (SELECT 1 FROM derived_source d WHERE d.version=a.version)
            AND 2=(SELECT count(*) FROM ai_permission p WHERE p.version=a.version
                AND p.generation=(SELECT max(e.generation) FROM extraction e WHERE e.version=a.version)
                AND p.purpose='classify' AND p.material IN ('text','question')
                AND p.background=%s AND p.allowed))""", (version,background))
    excluded = set()
    for owner, fields in rows:
        for label in fields.get("classification", []) + fields.get("tags", []):
            groups.setdefault(aliases.get(label, label), [])
        if str(owner) == version:
            excluded.update(aliases.get(label, label) for label in fields.get("excluded", []))
    return {name: groups[name] for name in sorted(groups.keys() - excluded)}

def classification_resolved(db,version):
    _,pinned,excluded,rules=label_policy(db,version)
    return bool(pinned or (rules.keys()-excluded))


def ask(database,data,purpose,adapter=None,originals=None, *, preview=False, require_review=False, session_hash=None):
    if not isinstance(data,dict): abort(400)
    with database() as db:
        paused,revision=state(db)
        if paused: return dict(error="AI가 일시 정지됐습니다."),409
        wait=db.execute("SELECT wait_reason FROM assistant_settings WHERE id=1").fetchone()[0]
        if wait: return dict(error=wait),409
        if not preview and (adapter is None or not adapter.included_only()):
            return dict(message=BLOCKED,error=BLOCKED),403
        background=data.get("background",False)
        if type(background) is not bool: abort(400)
        schedule = data.get("schedule",False)
        if type(schedule) is not bool or (schedule and purpose!="ask"): abort(400)
        if background and require_review and purpose!="classify": abort(403)
        entries=data.get("sources")
        question=data.get("question","")
        if not isinstance(entries,list) or not 1<=len(entries)<=32 or not isinstance(question,str) or len(question)>4000: abort(400)
        sources=[]; identity=[];omissions=[]
        focuses=set()
        for entry in entries:
            if not isinstance(entry,dict) or set(entry)-{"version","generation","blocks","image"}: abort(400)
            image = entry.get("image", False)
            if type(image) is not bool or (image and (len(entries) != 1 or entry.get("blocks") is not None)): abort(400)
            v=version_id(entry.get("version"));g=entry.get("generation")
            if type(g) is not int or not permitted(db,v,g,purpose,"text",background) or not permitted(db,v,g,purpose,"question",background): abort(403)
            if image and not permitted(db,v,g,purpose,"image",background): abort(403)
            row=db.execute("""SELECT result,coalesce(a.revision,0),a.fields FROM extraction e LEFT JOIN annotations a ON a.version=e.version
                WHERE e.version=%s AND e.generation=%s""",(v,g)).fetchone()
            if not row: abort(404)
            wanted=entry.get("blocks")
            if wanted is not None and (not isinstance(wanted,list) or not wanted or not all(type(n) is int and 1<=n<=len(row[0]["blocks"]) for n in wanted)): abort(400)
            if wanted is not None: wanted = sorted(set(wanted))
            if schedule and (len(entries)!=1 or image or background): abort(400)
            if background and require_review:
                if len(entries)!=1 or wanted is None or image: abort(400)
                if classification_resolved(db,v):
                    return dict(message="사용자 분류 또는 로컬 규칙으로 분류됐습니다.",local=True),200
            focuses.add(summary_focus((row[2] or {}).get("document_kind","")))
            positions=table_positions(row[0]["blocks"])
            selected=set(wanted) if wanted is not None else None
            item = dict(version=str(v),generation=g,revision=row[1],blocks=wanted)
            if background: item["background"] = True
            if image: item["image"] = True
            identity.append(item)
            omissions.extend(row[0].get("omissions",[]))
            for n,b in enumerate(row[0]["blocks"],1):
                if selected is None or n in selected:
                    sources.append(dict(version=str(v),generation=g,block=n,text=b["text"],anchor=b["anchor"]))
                    for field in ("row_span","column_span","confidence"):
                        if field in b:
                            sources[-1][field] = b[field]
                    if n in positions:
                        cell=dict(positions[n])
                        if selected is not None:
                            headers=cell["headers"]
                            cell["headers"]=[h for h in headers if h in selected]
                            if len(headers)!=len(cell["headers"]): cell["missing_header"]=True
                        if cell["headers"]:
                            cell["header_text"] = [row[0]["blocks"][h-1]["text"][:120] for h in cell["headers"]]
                        sources[-1]["cell"]=cell
            if image:
                if not sources:
                    sources.append(dict(version=str(v),generation=g,block=None,text=""))
                sources[0]["image_url"] = original_image(db, originals, v)
        prompt_revision = "schedule-1" if schedule else "table-evidence-2"
        model_task = "schedule" if schedule else purpose
        model_question = question
        if purpose=="summary":
            focus=next(iter(focuses)) if len(focuses)==1 else summary_focus("")
            model_question=(question+"\n"+focus).strip()
            prompt_revision="typed-summary-1"
        candidates = None
        if purpose == "classify":
            if len(identity) != 1: abort(422)
            prompt_revision = "classification-3"
            candidates = classification_candidates(db, identity[0]["version"], background)
        cache_inputs = [prompt_revision,revision,adapter.model,getattr(adapter,"session",None),background,purpose,question,identity]
        if candidates is not None:
            cache_inputs.append(candidates)
        key=hashlib.sha256(json.dumps(cache_inputs,sort_keys=True).encode()).hexdigest()
        maximum=call_limit(len(sources),purpose)
        if not maximum: return dict(error="인용할 근거가 없습니다."),422
        if background and require_review and maximum!=1: return dict(error="배경 분류는 최대 32개 블록을 선택해 주세요."),422
        if preview or require_review:
            requests=[model_request(adapter.model,model_task,model_question,sources[i:i+32],candidates)
                      for i in range(0,len(sources),32)]
            review=hashlib.sha256(json.dumps([key,requests,maximum],sort_keys=True).encode()).hexdigest()
            if preview:
                for body in requests:
                    for part in body["input"][0]["content"]:
                        if part["type"]=="input_image":
                            part["image_url"]="선택한 이미지 원본 전체 · "+identity[0]["version"]
                return dict(review=review,max_calls=maximum,requests=requests,
                            combines=maximum-len(requests),background=background),200
            if data.get("review")!=review:
                return dict(error="전송 범위가 달라졌거나 확인되지 않았습니다. 미리보기를 다시 열어 주세요."),428
            if type(data.get("max_calls")) is not int or data["max_calls"]!=maximum:
                return dict(error="최대 호출 수를 확인해 주세요."),422
        cached=db.execute("SELECT id,answer FROM ai_record WHERE cache_key=%s",(key,)).fetchone()
        if cached: return dict(id=str(cached[0]),answer=cached[1],cached=True),200
    if not sources: return dict(message="인용할 근거가 없습니다."),422
    def check(db):
        if session_hash and not db.execute("""SELECT 1 FROM owner WHERE id=1 AND session_hash=%s
                AND last_seen>now()-interval '15 minutes'""",(session_hash,)).fetchone(): abort(401)
        if state(db)!=(False,revision) or not adapter.included_only(): abort(409)
        for item in identity:
            s=item["version"];g=item["generation"]
            if require_review and db.execute("""SELECT 1 FROM extract_job WHERE version=%s
                    AND (generation<>%s OR status NOT IN ('ready','partial'))""",(s,g)).fetchone(): abort(409)
            if (background or schedule) and not db.execute("""SELECT 1 FROM extract_job WHERE version=%s
                    AND generation=%s AND status IN ('ready','partial')""",(s,g)).fetchone(): abort(409)
            if background and require_review and classification_resolved(db,s): abort(409)
            if not permitted(db,s,g,purpose,"text",background) or not permitted(db,s,g,purpose,"question",background): abort(403)
            if item.get("image") and not permitted(db,s,g,purpose,"image",background): abort(403)
            row=db.execute("SELECT revision FROM annotations WHERE version=%s",(s,)).fetchone()
            if (row or (0,))[0]!=item["revision"]: abort(409)
        if candidates is not None and classification_candidates(db,identity[0]["version"],background) != candidates:
            abort(409)
    # Commit dispatch authorization before I/O so a pause can reject a late reply.
    run=uuid4()
    priority={"ask":0,"summary":1,"classify":2}[purpose]
    with database() as db:
        check(db)
        request_key=key
        if background and require_review:
            item=identity[0]
            request_key=f"background-classify/{item['version']}/{item['generation']}"
            if db.execute("SELECT 1 FROM ai_run WHERE priority=2 AND status IN ('queued','running')").fetchone():
                return dict(error="앞서 접수한 분류가 진행 중입니다."),409
        claim=db.execute("""INSERT INTO ai_run(id,status,priority,purpose,request_key) VALUES(%s,'queued',%s,%s,%s)
            ON CONFLICT(request_key) DO NOTHING RETURNING id""",(run,priority,purpose,request_key)).fetchone()
        if not claim:
            cached=db.execute("SELECT id,answer FROM ai_record WHERE cache_key=%s",(key,)).fetchone()
            if cached: return dict(id=str(cached[0]),answer=cached[1],cached=True),200
            return dict(error="이미 접수한 요청입니다. 다시 전송하지 않았습니다."),409
    def generate(chunk,task):
        deadline=time.monotonic()+60
        while True:
            with database() as db:
                check(db)
                first=db.execute("""SELECT id FROM ai_run WHERE status IN ('queued','running')
                    ORDER BY (status='running') DESC,priority,created,id LIMIT 1""").fetchone()
                if first and first[0]==run:
                    if not db.execute("""UPDATE ai_run SET status='running',dispatches=dispatches+1
                        WHERE id=%s AND dispatches<%s""",(run,maximum)).rowcount: abort(409)
                    break
            if time.monotonic()>=deadline: raise TimeoutError()
            time.sleep(0.05)
        try:
            if task == "classify":
                part=adapter.generate(task,model_question,chunk,classification_candidates=candidates)
            else:
                part=adapter.generate(task,model_question,chunk)
        except DispatchDenied:
            with database() as db:
                db.execute("UPDATE ai_run SET dispatches=dispatches-1 WHERE id=%s",(run,))
            raise
        if not isinstance(part,dict) or part.get("status") not in ("supported","partial","conflict","unanswered"): abort(422)
        if part["status"]=="unanswered":
            return {"status":"unanswered","text":"제공한 근거에 답이 기재되어 있지 않습니다.","citations":[]}
        part = normalize_answer(task, chunk, part)
        if not supported_part(chunk,part): abort(422)
        part.pop("verified_schedules",None)
        candidates_out=part.pop("schedules",[])
        if schedule:
            valid=verified_schedules(chunk,part["citations"],candidates_out) if part["status"]=="supported" else []
            part["verified_schedules"]=valid
            part["schedule_review_required"]=not valid or len(valid)!=len(candidates_out)
        return part

    def complete():
        parts=[]
        sections=[]
        try:
            for start in range(0,len(sources),32):
                parts.append(generate(sources[start:start+32],model_task))
            if purpose=="summary" and len(parts)>1:
                sections=parts[:]
                lookup={(s["version"],s["generation"],s["block"]):s for s in sources}
                while len(parts)>1:
                    combined=[]
                    for i in range(0,len(parts),8):
                        evidence=[]
                        for part in parts[i:i+8]:
                            for citation in part["citations"]:
                                source=lookup[(citation["version"],citation["generation"],citation["block"])]
                                # Only pre-approved source text is reused for synthesis.
                                excerpt = {k:source[k] for k in ("version","generation","block","cell") if k in source}
                                evidence.append(dict(excerpt, text=citation["quote"]))
                        combined.append(generate(evidence,"summary") if evidence else parts[i])
                    parts=combined
        except (TimeoutError,ConnectionError,QuotaLimit,AuthenticationExpired) as error:
            reason="한도 대기" if isinstance(error,QuotaLimit) else "재인증 필요" if isinstance(error,AuthenticationExpired) else "연결 중단"
            with database() as db:
                db.execute("UPDATE ai_run SET status=%s,completed=now() WHERE id=%s",(reason,run))
                db.execute("UPDATE assistant_settings SET wait_reason=%s,policy_revision=policy_revision+1 WHERE id=1",(reason,))
            return dict(error=reason+" · 수동 재개가 필요합니다."),429 if isinstance(error,QuotaLimit) else 503
        except Exception:
            with database() as db:
                db.execute("UPDATE ai_run SET status='rejected',completed=now() WHERE id=%s AND status IN ('queued','running')",(run,))
            raise
        try:
            answer=dict(prompt_revision=prompt_revision,parts=parts,sections=sections,omissions=omissions,blocks_read=len(sources))
            with database() as db:
                check(db)
                db.execute("UPDATE ai_run SET status='published',completed=now() WHERE id=%s",(run,))
                if purpose=="classify":
                    item=identity[0]; version=item["version"]; generation=item["generation"]
                    suggestions=[]
                    for part in parts:
                        if part["status"]!="supported": continue
                        names=part.get("labels",[])
                        if not isinstance(names,list): abort(422)
                        for name in names:
                            if not isinstance(name,str) or not 0<len(name)<=120: abort(422)
                            suggestions.append((name,part["citations"][0]["quote"]))
                    if any(part["status"]=="supported" for part in parts):
                        store_labels(db,version,generation,suggestions)
                record=db.execute("""INSERT INTO ai_record VALUES(%s,now(),%s,%s,%s,%s,%s,%s,%s)
                  ON CONFLICT(cache_key) DO UPDATE SET cache_key=excluded.cache_key RETURNING id""",
                  (uuid4(),purpose,question,adapter.model,revision,Jsonb(identity),Jsonb(answer),key)).fetchone()[0]
            return dict(id=str(record),answer=answer),201
        except Exception:
            with database() as db:
                db.execute("UPDATE ai_run SET status='rejected',completed=now() WHERE id=%s AND status IN ('queued','running')",(run,))
            raise

    if background and require_review:
        def dispatch_once():
            try:
                complete()
            except Exception:
                # complete() persists rejected/interrupted state before surfacing a failure.
                return
        Thread(target=dispatch_once,daemon=True).start()
        return dict(run=str(run),message="승인한 범위의 배경 분류를 접수했습니다."),202
    return complete()


from .subscription_api import broker

def register_assistant(app,authorize,database,originals=None,call=broker):
    def invalidate_pending(message):
        # The database decision persists even when the local broker is unavailable.
        result, code = call("invalidate", {})
        if code != 200 or result.get("invalidated") is not True:
            message += " 접수 중이던 요청의 차단 확인은 보류 중입니다."
        return jsonify(message=message)

    @app.get("/api/v1/assistant/state")
    def assistant_state():
        authorize()
        with database() as db:
            paused,revision=state(db)
            counts=dict(db.execute("SELECT status,count(*) FROM ai_run GROUP BY status").fetchall())
            grants=db.execute("""SELECT count(*) FROM ai_permission p JOIN visible_version v ON v.id=p.version
                WHERE p.allowed AND v.trashed_at IS NULL""").fetchone()[0]
            sent=db.execute("SELECT coalesce(sum(dispatches),0) FROM ai_run").fetchone()[0]
            wait=db.execute("SELECT wait_reason FROM assistant_settings WHERE id=1").fetchone()[0]
        connection,code=call("state",{})
        if code == 200 and connection.get("requires_signin"):
            wait = "재인증 필요"
        return jsonify(paused=paused,revision=revision,connection_known=code==200,connected=code==200 and connection["connected"],plan_granted=code==200 and bool(connection.get("plan_granted")),saved_grants=grants,usage=counts,dispatches=int(sent),wait=wait,
                       message="AI 일시 정지" if paused else (wait or BLOCKED))

    @app.get("/api/v1/assistant/runs/<uuid:run>")
    def run_status(run):
        authorize()
        with database() as db:
            row=db.execute("SELECT status,dispatches FROM ai_run WHERE id=%s",(run,)).fetchone()
        if not row: abort(404)
        return jsonify(status=row[0],dispatches=row[1])

    @app.post("/api/v1/assistant/<action>")
    def assistant_control(action):
        token=authorize()
        data=request.get_json()
        if not isinstance(data,dict): abort(400)
        if action=="preview":
            purpose=data.get("purpose")
            if purpose not in PURPOSES: abort(400)
            result,status=ask(database,data,purpose,LensSender(call),originals,preview=True,require_review=True)
            return jsonify(result),status
        if action in PURPOSES:
            result,status=ask(database,data,action,LensSender(call),originals,require_review=True,
                              session_hash=hashlib.sha256(token.encode()).hexdigest() if isinstance(token,str) else None)
            return jsonify(result),status
        with database() as db:
            state(db)
            if action in ("pause","resume","disconnect"):
                wait = db.execute("SELECT wait_reason FROM assistant_settings WHERE id=1").fetchone()[0]
                auth_hold = wait in ("재인증 필요", "수동 재개 필요")
                if action == "resume" and auth_hold:
                    connection, code = call("state", {})
                    if code != 200 or not connection.get("connected"):
                        return jsonify(error="재인증 필요"),409
                remaining = wait if action == "pause" and auth_hold else ""
                db.execute("UPDATE assistant_settings SET paused=%s,wait_reason=%s,policy_revision=policy_revision+1 WHERE id=1",
                           (action!="resume",remaining))
                if action in ("pause","disconnect"): db.execute("UPDATE ai_run SET status='cancelled',completed=now() WHERE status IN ('running','queued')")
                if action=="disconnect": db.execute("DELETE FROM ai_permission")
                if action=="disconnect":
                    result,code=call("disconnect",{})
                    if code!=200:return jsonify(result),code
                    return jsonify(message="결에서 연결을 해제했습니다.",revoked=result.get("revoked"))
                if action=="pause": return invalidate_pending("AI 전송을 정지했습니다.")
                return jsonify(message=BLOCKED)
            if action=="permission":
                v=version_id(data.get("version"));g=data.get("generation");purpose=data.get("purpose");material=data.get("material")
                if purpose not in PURPOSES or material not in ("question","text","image") or type(g) is not int or not all(type(data.get(k)) is bool for k in ("background","allowed")): abort(400)
                if not db.execute("SELECT 1 FROM extraction WHERE version=%s AND generation=%s",(v,g)).fetchone(): abort(404)
                db.execute("""INSERT INTO ai_permission VALUES(%s,%s,%s,%s,%s,%s)
                  ON CONFLICT(version,generation,purpose,material,background) DO UPDATE SET allowed=excluded.allowed""",
                  (v,g,purpose,material,data["background"],data["allowed"]))
                db.execute("UPDATE assistant_settings SET policy_revision=policy_revision+1 WHERE id=1")
                if not data["allowed"]: return invalidate_pending("전송 권한을 철회했습니다.")
                return jsonify(message="전송 권한을 갱신했습니다. "+BLOCKED)
        abort(404)
