import base64
import http.client
import json
from uuid import uuid4
from flask import abort, jsonify, request, Response
from psycopg.types.json import Jsonb
from .links import MAX_HTML, normalized, snapshot, caption_extension, caption_snapshot


def retrieve(url):
    conn = http.client.HTTPConnection("url-proxy",8080,timeout=15)
    try:
        conn.request("POST","/fetch",body=json.dumps({"url":url}),headers={"Content-Type":"application/json"})
        response = conn.getresponse()
        if response.status != 200: raise ValueError("접근 제한 또는 공개 HTML 확보 실패")
        result=json.loads(response.read(MAX_HTML*2))
        raw=base64.b64decode(result["raw"],validate=True)
        if caption_extension(url):
            content=raw.decode(result["charset"]).lstrip("\ufeff")
            return raw,"제공 자막",caption_snapshot(content)
        title,paragraphs=snapshot(raw.decode(result["charset"],errors="replace"))
        return raw,title,paragraphs
    finally:
        conn.close()


def register_links(app, authorize, database, fetch=retrieve):
    @app.post("/api/v1/links")
    @app.post("/api/v1/links/<uuid:link>/retry")
    def collect_link(link=None):
        authorize()
        body=request.get_json()
        def require_rights(url):
            if caption_extension(url) and (not isinstance(body,dict) or body.get("caption_rights") is not True):
                abort(403)
        if link is None:
            original=body.get("url") if isinstance(body,dict) else None
            try: url=normalized(original)
            except ValueError: return jsonify(error="공개 HTTP 또는 HTTPS URL을 입력해 주세요."),400
            require_rights(url)
            link=uuid4()
            with database() as db:
                db.execute("INSERT INTO collected_link(id,url,normalized) VALUES(%s,%s,%s)",(link,original,url))
        else:
            with database() as db:
                row=db.execute("SELECT normalized FROM collected_link WHERE id=%s AND trashed_at IS NULL",(link,)).fetchone()
                if not row: abort(404)
                url=row[0]
            require_rights(url)
        try:
            raw,title,paragraphs=fetch(url)
            error=None
        except (OSError,ValueError,LookupError,http.client.HTTPException):
            raw,title,paragraphs=None,"",[]
            error="접근 제한·오프라인 또는 형식 제한으로 본문을 확보하지 못했습니다."
        with database() as db:
            if not db.execute("SELECT 1 FROM collected_link WHERE id=%s AND trashed_at IS NULL FOR UPDATE",(link,)).fetchone():abort(404)
            revision=db.execute("""INSERT INTO link_attempt(link,raw,title,paragraphs,error) VALUES(%s,%s,%s,%s,%s)
                RETURNING id""",(link,raw,title,Jsonb(paragraphs),error)).fetchone()[0]
        return jsonify(id=str(link),revision=revision,title=title,state="링크 전용" if error else "사본 저장",
                       error=error,paragraphs=paragraphs),201

    @app.get("/api/v1/links/<uuid:link>/copies/<int:revision>")
    def link_copy(link,revision):
        authorize()
        with database() as db:
            row=db.execute("SELECT raw,l.normalized FROM link_attempt a JOIN collected_link l ON l.id=a.link WHERE a.id=%s AND link=%s AND l.trashed_at IS NULL",(revision,link)).fetchone()
        if not row or row[0] is None: abort(404)
        return Response(bytes(row[0]),mimetype="application/octet-stream",
                        headers={"Content-Disposition":"attachment; filename=snapshot."+(caption_extension(row[1]) or "html")})

    @app.post("/api/v1/links/<uuid:link>/notes")
    def supplement(link):
        authorize()
        data=request.get_json()
        note=data.get("text") if isinstance(data,dict) else None
        if not isinstance(note,str) or not note.strip(): return jsonify(error="본문을 입력해 주세요."),400
        with database() as db:
            if not db.execute("SELECT 1 FROM collected_link WHERE id=%s AND trashed_at IS NULL",(link,)).fetchone(): abort(404)
            db.execute("INSERT INTO link_note(link,body) VALUES(%s,%s)",(link,note))
        return jsonify(stored=True),201
