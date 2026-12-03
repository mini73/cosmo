import base64
from pathlib import Path
from flask import abort,jsonify,request,Response
from .worker import parse
from .jobs import change


def register_status(app,authorize,database):
    @app.get("/api/v1/collection")
    def collection():
        authorize()
        with database() as db:
            rows=db.execute("""SELECT v.id,c.name,c.relative_path,ck.state,j.status,j.generation,b.created,
                c.batch,c.file_key,v.trashed_at,EXISTS(SELECT 1 FROM search_passage p WHERE p.source=v.id),
                EXISTS(SELECT 1 FROM search_passage p WHERE p.source=v.id AND p.kind='body'),
                (SELECT count(*) FROM proposal pr JOIN planner_source ps ON ps.version=pr.version
                 WHERE pr.version=v.id AND ps.allowed AND pr.state='discovered'),
                EXISTS(SELECT 1 FROM planner_source ps WHERE ps.version=v.id AND ps.allowed
                       AND ps.last_generation<j.generation AND j.status IN ('ready','partial')) FROM capture c JOIN original_version v ON v.id=c.version
                JOIN intake_batch b ON b.key=c.batch JOIN extract_job j ON j.version=v.id
                LEFT JOIN original_check ck ON ck.sha=v.sha WHERE v.trashed_at IS NULL AND EXISTS(SELECT 1 FROM visible_version z WHERE z.id=v.id) ORDER BY c.created DESC,c.batch,c.file_key""").fetchall()
            links=db.execute("""SELECT l.id,l.url,a.id,a.title,a.error,a.paragraphs FROM collected_link l
                LEFT JOIN LATERAL (SELECT * FROM link_attempt WHERE link=l.id ORDER BY id DESC LIMIT 1) a ON true
                WHERE l.trashed_at IS NULL ORDER BY l.created DESC""").fetchall()
        return jsonify(files=[dict(version=str(v),name=n,path=p,storage=s,extraction=e,generation=g,
            proposal_processing=scanning,pending_proposals=pending,body_indexed=body_indexed,search="휴지통 제외" if trashed else "색인됨" if indexed else "미색인",ai="미실행",map="미생성",retention="휴지통" if trashed else "보관 중",batch=b,key=k)
            for v,n,p,s,e,g,_,b,k,trashed,indexed,body_indexed,pending,scanning in rows],links=[dict(id=str(i),url=u,revision=r,title=t,error=e,
            paragraphs=ps) for i,u,r,t,e,ps in links])

    @app.post("/api/v1/extractions/<uuid:version>/<action>")
    def control_extraction(version,action):
        authorize()
        if action not in ("retry","cancel","reprocess"): abort(404)
        with database() as db:
            data=request.get_json()
            disposition=data.get("original","keep") if isinstance(data,dict) else None
            if disposition not in ("keep","trash") or (action!="cancel" and disposition=="trash"): abort(400)
            if not change(db,version,action): return jsonify(error="현재 상태에서는 수행할 수 없습니다."),409
            if disposition=="trash":
                db.execute("UPDATE original_version SET trashed_at=now() WHERE id=%s",(version,))
        return jsonify(changed=True)

    @app.get("/api/v1/extractions/<uuid:version>/<int:generation>")
    def result(version,generation):
        authorize()
        with database() as db:
            row=db.execute("SELECT result FROM extraction JOIN visible_version v ON v.id=version WHERE version=%s AND generation=%s",
                           (version,generation)).fetchone()
        if not row: abort(404)
        return jsonify(row[0])

    @app.get("/api/v1/extractions/<uuid:version>/<int:generation>/blocks/<int:block>/region.png")
    @app.get("/api/v1/extractions/<uuid:version>/<int:generation>/blocks/<int:block>/member")
    def region(version,generation,block):
        authorize()
        with database() as db:
            row=db.execute("""SELECT v.sha,v.name,v.size,e.result->'blocks'->%s->'anchor'
                FROM visible_version v JOIN extraction e ON e.version=v.id
                JOIN original_check c ON c.sha=v.sha AND c.state='ready'
                WHERE v.id=%s AND e.generation=%s""",(block-1,version,generation)).fetchone()
        if block<1 or not row or not row[3]: abort(404)
        try:
            member = request.path.endswith("/member")
            if member and not ("attachment" in row[3] or "member" in row[3]): abort(404)
            if not member and "bbox" not in row[3]: abort(404)
            result=parse(Path("/state/originals")/row[0],row[1],row[2],row[3])
            if member:
                from flask import send_file
                from io import BytesIO
                name = Path(row[3].get("attachment") or row[3]["member"]).name
                name = "".join(c for c in name if c.isprintable() and c not in "/\\:")[:220] or "attachment"
                return send_file(BytesIO(base64.b64decode(result["member"],validate=True)),as_attachment=True,
                                 download_name=name,mimetype="application/octet-stream")
            return Response(base64.b64decode(result["png"],validate=True),mimetype="image/png")
        except (OSError,ValueError,KeyError): abort(503)
