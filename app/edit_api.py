from datetime import date
from .classification import refresh_labels
from flask import abort,jsonify,request
from psycopg.types.json import Jsonb

LISTS={"tags","classification","bundles","excluded","topics","courses","projects"}
TEXT={"title","note","summary","ocr","document_date","document_kind"}

def fields_from(value):
    if not isinstance(value,dict) or value.keys() - (LISTS|TEXT): abort(400)
    for key,v in value.items():
        if key in LISTS:
            if not isinstance(v,list) or len(v)>128 or not all(isinstance(t,str) and 0<len(t.strip())<=120 for t in v): abort(400)
        elif not isinstance(v,str) or len(v)>16000: abort(400)
        if key=="document_date" and v:
            try: date.fromisoformat(v)
            except ValueError: abort(400)
    return {k:v for k,v in value.items() if k!="document_date" or v}

def store(db,version,revision,before,after):
    db.execute("""INSERT INTO edit_history(version,revision,before_value,after_value) VALUES(%s,%s,%s,%s)""",
               (version,revision+1,Jsonb(before),Jsonb(after)))
    db.execute("""INSERT INTO annotations VALUES(%s,%s,%s) ON CONFLICT(version) DO UPDATE SET
        revision=excluded.revision,fields=excluded.fields""",(version,revision+1,Jsonb(after)))

def register_edits(app,authorize,database):
    @app.route("/api/v1/files/<uuid:version>/edits",methods=["GET","POST"])
    def edit(version):
        authorize()
        with database() as db:
            if request.method=="POST": db.execute("LOCK TABLE tag_alias IN ROW SHARE MODE")
            record=db.execute("SELECT name,sha FROM visible_version WHERE id=%s AND trashed_at IS NULL FOR UPDATE",(version,)).fetchone()
            if not record: abort(404)
            row=db.execute("SELECT revision,fields FROM annotations WHERE version=%s",(version,)).fetchone()
            rev,before=row or (0,{})
            if request.method=="GET":
                rules=db.execute("""SELECT scope,match_class,label,excluded,reason FROM classification_rule
                    WHERE (scope='document' AND owner_version=%s) OR (scope='classification' AND match_class=ANY(%s::text[]))
                    ORDER BY id""",(version,before.get("classification",[]))).fetchall()
                labels=db.execute("""SELECT l.label,l.origin,l.reason FROM suggested_label l JOIN extract_job j
                    ON j.version=l.version AND j.generation=l.generation WHERE l.version=%s ORDER BY label""",(version,)).fetchall()
                return jsonify(suggestions=labels,name=record[0],sha256=record[1],revision=rev,fields=before,rules=rules)
            data=request.get_json()
            if not isinstance(data,dict) or type(data.get("revision")) is not int: abort(400)
            if data["revision"]!=rev: return jsonify(error="다른 창에서 수정했습니다. 최신 값을 다시 열어 주세요.",revision=rev),409
            if data.get("undo"):
                prev=db.execute("SELECT before_value FROM edit_history WHERE version=%s AND revision=%s",(version,rev)).fetchone()
                if not prev: abort(409)
                after=prev[0]
            else:
                after=fields_from(data.get("fields"))
                aliases=dict(db.execute("SELECT alias,canonical FROM tag_alias").fetchall())
                for key in LISTS & after.keys():
                    after[key]=list(dict.fromkeys(aliases.get(s.strip(),s.strip()) for s in after[key]))
            store(db,version,rev,before,after)
            if any(before.get(k) != after.get(k) for k in ("classification","excluded")):
                refresh_labels(db, version)
        return jsonify(revision=rev+1,fields=after)

    @app.post("/api/v1/files/<uuid:version>/rules")
    def set_rule(version):
        authorize()
        data=request.get_json()
        if not isinstance(data,dict): abort(400)
        scope=data.get("scope")
        if scope not in ("document","classification") or type(data.get("excluded")) is not bool: abort(400)
        if not all(isinstance(data.get(k),str) and 0<len(data[k].strip())<=200 for k in ("label","reason")): abort(400)
        match=data.get("match_class","")
        if not isinstance(match,str) or len(match)>120 or (scope=="classification" and not match): abort(400)
        with database() as db:
            if not db.execute("SELECT id FROM visible_version WHERE id=%s AND trashed_at IS NULL",(version,)).fetchone(): abort(404)
            db.execute("""INSERT INTO classification_rule(owner_version,scope,match_class,label,excluded,reason)
            VALUES(%s,%s,%s,%s,%s,%s) ON CONFLICT(owner_version,scope,match_class,label)
            DO UPDATE SET excluded=excluded.excluded,reason=excluded.reason""",
            (version,scope,match,data["label"],data["excluded"],data["reason"]))
            refresh_labels(db, version, match if scope=="classification" else None)
        return jsonify(saved=True)

    @app.post("/api/v1/tags/merge")
    def merge():
        authorize()
        data=request.get_json()
        if not isinstance(data,dict): abort(400)
        old,new=data.get("old"),data.get("new")
        if not all(isinstance(t,str) and 0<len(t.strip())<=120 for t in (old,new)): abort(400)
        old,new=old.strip(),new.strip()
        with database() as db:
            db.execute("LOCK TABLE tag_alias IN EXCLUSIVE MODE")
            aliases=dict(db.execute("SELECT alias,canonical FROM tag_alias").fetchall())
            old,new=aliases.get(old,old),aliases.get(new,new)
            if old==new: return jsonify(saved=True)
            db.execute("UPDATE tag_alias SET canonical=%s WHERE canonical=%s",(new,old))
            db.execute("INSERT INTO tag_alias VALUES (%s,%s) ON CONFLICT(alias) DO UPDATE SET canonical=excluded.canonical",(old,new))
            for ver,rev,fields in db.execute("""SELECT a.version,a.revision,a.fields FROM annotations a JOIN visible_version v ON v.id=a.version
                ORDER BY v.id FOR UPDATE OF v""").fetchall():
                after=fields.copy()
                for key in LISTS & fields.keys():
                    after[key]=list(dict.fromkeys(new if t==old else t for t in fields[key]))
                if after!=fields: store(db,ver,rev,fields,after)
            db.execute("""INSERT INTO classification_rule(owner_version,scope,match_class,label,excluded,reason)
                SELECT owner_version,scope,CASE WHEN match_class=%s THEN %s ELSE match_class END,
                CASE WHEN label=%s THEN %s ELSE label END,bool_or(excluded),string_agg(DISTINCT reason,' · ')
                FROM classification_rule WHERE match_class=%s OR label=%s GROUP BY 1,2,3,4
                ON CONFLICT(owner_version,scope,match_class,label) DO UPDATE SET
                excluded=classification_rule.excluded OR excluded.excluded,reason=excluded.reason""",(old,new,old,new,old,old))
            db.execute("DELETE FROM classification_rule WHERE match_class=%s OR label=%s",(old,old))
            db.execute("""INSERT INTO suggested_label SELECT version,generation,%s,origin,reason
                FROM suggested_label WHERE label=%s ON CONFLICT DO NOTHING""",(new,old))
            db.execute("DELETE FROM suggested_label WHERE label=%s",(old,))
        return jsonify(saved=True)
