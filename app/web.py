import secrets
import psycopg
from flask import Flask, abort, jsonify, request, send_file
from werkzeug.security import check_password_hash, generate_password_hash
from .bootstrap import digest
from .core import readiness
from psycopg.types.json import Jsonb
from uuid import uuid4
from .originals import Originals
from .intake import FILE_LIMIT, ManifestError, valid_key, validate_manifest
from .db import connect
from .diagnostics import inspect

HOST = "127.0.0.1:8765"
def create_app(database=connect, inspect_state=inspect, originals=None, planner_today=None, assistant_call=None):
    originals = originals or Originals("/state/originals")
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 8192
    @app.before_request
    def boundary():
        if request.endpoint == "batch":
            request.max_content_length = 8 * 1024 * 1024
        if request.endpoint == "upload":
            request.max_content_length = FILE_LIMIT
        if request.host != HOST: abort(403)
        if request.method=="POST" and (request.headers.get("Origin")!="http://"+HOST or not (request.is_json or (request.endpoint == "upload" and request.mimetype == "application/octet-stream"))):
            abort(403)
    @app.after_request
    def privacy(response):
        response.headers.update({"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",
                                 "Content-Security-Policy":"default-src 'self'; frame-ancestors 'none'; base-uri 'none'"})
        return response
    @app.errorhandler(401)
    @app.errorhandler(403)
    def denied(error):
        return jsonify(error="접근이 거부되었습니다."), error.code
    @app.errorhandler(psycopg.Error)
    def database_unavailable(error):
        return jsonify(error="저장소에 연결할 수 없습니다. 로컬 DB 상태를 확인해 주세요."), 503
    @app.get("/")
    def index():
        return app.send_static_file("index.html")
    @app.post("/setup")
    @app.post("/login")
    def authenticate():
        data = request.get_json()
        if not isinstance(data,dict): abort(403)
        password = data.get("password")
        if not isinstance(password,str) or not 1<=len(password)<=1024: abort(403)
        setup = request.path=="/setup"
        with database() as db:
            hashed, setup_hash, fresh, blocked = db.execute("""SELECT password, setup_hash,
                expires>now(),blocked_until>now() FROM owner WHERE id=1 FOR UPDATE""").fetchone()
            if blocked: abort(403)
            if setup:
                code=data.get("code")
                ok = (not hashed and fresh and len(password)>=12 and isinstance(code,str)
                      and secrets.compare_digest(digest(code),setup_hash or ""))
            else:
                ok = hashed and check_password_hash(hashed,password)
            if not ok:
                db.execute("""UPDATE owner SET failures=failures+1,
                    blocked_until=CASE WHEN failures>=4 THEN now()+interval '1 minute' END
                    WHERE id=1""")
                return jsonify(error="인증 실패"),403
            if setup:
                db.execute("""UPDATE owner SET password=%s,setup_hash=NULL,expires=NULL,failures=0,
                            blocked_until=NULL WHERE id=1""",(generate_password_hash(password),))
                return jsonify(registered=True)
            token=secrets.token_urlsafe(32)
            db.execute("UPDATE owner SET session_hash=%s,last_seen=now(),failures=0,blocked_until=NULL WHERE id=1",(digest(token),))
        response=jsonify(csrf=digest("csrf/"+token))
        response.set_cookie("gyeol_session",token,httponly=True,samesite="Strict",path="/")
        return response
    active_session = "id=1 AND session_hash=%s AND last_seen>now()-interval '15 minutes'"

    @app.get("/api/v1/session")
    def session_status():
        token = request.cookies.get("gyeol_session")
        if not token:
            abort(401)
        with database() as db:
            if not db.execute("SELECT 1 FROM owner WHERE " + active_session, (digest(token),)).fetchone():
                abort(401)
        return "", 204

    def authorize():
        token=request.cookies.get("gyeol_session","")
        if not token: abort(401)
        if request.method=="GET" and request.headers.get("X-Cosmo-Background")=="1":
            session_status()
            return token
        with database() as db:
            row=db.execute("UPDATE owner SET last_seen=now() WHERE " + active_session + " RETURNING id",(digest(token),)).fetchone()
            if not row: abort(401)
            if request.method=="POST":
                if not secrets.compare_digest(request.headers.get("X-CSRF-Token",""),digest("csrf/"+token)):
                    abort(403)
        return token

    @app.errorhandler(ManifestError)
    def invalid_manifest(error):
        return jsonify(error=str(error)), error.status

    @app.post("/api/v1/batches")
    def batch():
        authorize()
        body = request.get_json()
        if not isinstance(body, dict) or not valid_key(body.get("key")):
            raise ManifestError("배치 요청 키가 필요합니다.")
        items = validate_manifest(body.get("files"))
        with database() as db:
            inserted = db.execute(
                "INSERT INTO intake_batch(key,manifest) VALUES (%s,%s) ON CONFLICT DO NOTHING RETURNING key",
                (body["key"], Jsonb(items))).fetchone()
            if not inserted:
                prior = db.execute("SELECT manifest FROM intake_batch WHERE key=%s",(body["key"],)).fetchone()
                if prior[0] != items:
                    raise ManifestError("기존 배치 요청 키의 명세와 다릅니다.", 409)
        return jsonify(batch=body["key"], accepted=len(items)), 201 if inserted else 200

    @app.post("/api/v1/batches/<batch_key>/files/<key>")
    def upload(batch_key, key):
        authorize()
        if request.mimetype != "application/octet-stream":
            abort(415)
        with database() as db:
            record = db.execute("SELECT manifest FROM intake_batch WHERE key=%s",(batch_key,)).fetchone()
            item = next((entry for entry in record[0] if entry["key"] == key), None) if record else None
            if item is None:
                abort(404)
            db.execute("SELECT pg_advisory_xact_lock_shared(901101,1)")
            sha = item["sha256"]
            db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))",(sha,))
            previous = db.execute("SELECT c.version,j.generation FROM capture c JOIN extract_job j ON j.version=c.version WHERE c.batch=%s AND c.file_key=%s",
                                  (batch_key,key)).fetchone()
            document = None
            if not previous and "previous" in item:
                parent = db.execute("SELECT document_id FROM visible_version WHERE id=%s",
                                    (item["previous"],)).fetchone()
                if not parent:
                    raise ManifestError("대상 버전을 찾을 수 없습니다.", 404)
                document = parent[0]
                db.execute("SELECT id FROM document WHERE id=%s FOR UPDATE",(document,))
                if item.get("require_current"):
                    latest = db.execute("""SELECT id FROM visible_version WHERE document_id=%s AND trashed_at IS NULL
                        ORDER BY created DESC,id DESC LIMIT 1""",(document,)).fetchone()
                    if not latest or str(latest[0]) != item["previous"]:
                        raise ManifestError("원본 버전이 바뀌었습니다. 새 버전에서 다시 확인해 주세요.",409)
            try:
                originals.publish(request.stream, item["size"], sha)
            except OSError as error:
                if error.errno == 28:
                    return jsonify(error="원본 저장 공간이 부족합니다."),507
                raise
            db.execute("""INSERT INTO original_check(sha,state) VALUES (%s,'ready')
                ON CONFLICT(sha) DO UPDATE SET state='ready',checked=now()""",(sha,))
            if previous:
                return jsonify(version=str(previous[0]),generation=previous[1],stored=True),200
            prior = db.execute("""SELECT id FROM visible_version WHERE sha=%s AND trashed_at IS NULL
                AND (%s::uuid IS NULL OR document_id=%s) ORDER BY created,id LIMIT 1""",
                (sha,document,document)).fetchone()
            if prior and not item.get("require_current"):
                version = prior[0]
            else:
                version = uuid4()
                if document is None:
                    document = uuid4()
                    db.execute("INSERT INTO document VALUES (%s)",(document,))
                db.execute("INSERT INTO original_version(id,document_id,sha,name,size,declared_mime) VALUES (%s,%s,%s,%s,%s,%s)",
                           (version,document,sha,item["name"],item["size"],item.get("mime")))
                db.execute("INSERT INTO extract_job(id,version) VALUES (%s,%s)",(uuid4(),version))
            if item.get("planner"):
                db.execute("""INSERT INTO planner_source(version,allowed) VALUES (%s,true) ON CONFLICT(version)
                    DO UPDATE SET allowed=true,last_generation=0""",(version,))
            db.execute("INSERT INTO capture(batch,file_key,version,name,relative_path) VALUES (%s,%s,%s,%s,%s)",
                       (batch_key,key,version,item["name"],item.get("path")))
            generation=db.execute("SELECT generation FROM extract_job WHERE version=%s",(version,)).fetchone()[0]
        return jsonify(version=str(version),generation=generation,stored=True),201

    @app.get("/api/v1/originals/<uuid:version>")
    def original(version):
        authorize()
        with database() as db:
            row = db.execute("SELECT v.sha,v.name,c.state FROM visible_version v LEFT JOIN original_check c ON c.sha=v.sha WHERE v.id=%s",(version,)).fetchone()
        if not row:
            abort(404)
        if row[2] != "ready" or not originals.path(row[0]).is_file():
            return jsonify(error="원본 무결성 확인이 필요합니다."),503
        return send_file(originals.path(row[0]),as_attachment=True,download_name=row[1],
                         mimetype="application/octet-stream",etag=row[0])

    @app.post("/api/v1/originals/<uuid:version>/word-copy")
    @app.post("/api/v1/originals/<uuid:version>/office-copy")
    def word_copy(version):
        import io
        from .office_copy import replace_office_text
        authorize()
        data = request.get_json()
        if not isinstance(data,dict): abort(400)
        with database() as db:
            row = db.execute("""SELECT sha,name,size FROM visible_version WHERE id=%s AND trashed_at IS NULL""",
                             (version,)).fetchone()
            if not row: abort(404)
            fmt=row[1].rsplit(".",1)[-1].lower()
            if fmt not in ("docx","pptx","xlsx") or row[2]>16_000_000:
                raise ManifestError("16MB 이하 DOCX·PPTX·XLSX 파일을 선택해 주세요.")
            try:
                copy = replace_office_text(originals.path(row[0]).read_bytes(),fmt,data.get("old"),data.get("new"))
            except ValueError as error:
                raise ManifestError(str(error)) from error
        return send_file(io.BytesIO(copy),mimetype="application/octet-stream",as_attachment=True,download_name=row[1])

    @app.get("/api/v1/status")
    @app.post("/lock")
    def protected():
        token = authorize()
        if request.method == "POST":
            with database() as db:
                db.execute("UPDATE owner SET session_hash=NULL WHERE id=1 AND session_hash=%s",(digest(token),))
                response=jsonify(locked=True)
                response.delete_cookie("gyeol_session",path="/")
                return response
        return jsonify(**readiness(inspect_state),csrf=digest("csrf/"+token))
    from .link_store import register_links
    register_links(app, authorize, database)
    from .status_api import register_status
    register_status(app, authorize, database)
    from .search_api import register_search
    register_search(app, authorize, database)
    from .edit_api import register_edits
    register_edits(app,authorize,database)
    from .subscription_api import register_subscription
    register_subscription(app,authorize,database=database)
    from .assistant_api import register_assistant
    from .subscription_api import broker
    register_assistant(app,authorize,database,originals,call=assistant_call or broker)
    from .answer_history import register_history
    register_history(app,authorize,database,originals)
    from .map_api import register_map
    register_map(app,authorize,database)
    from .home import register_home
    register_home(app,session_status,database,planner_today)
    from .planner import register_planner
    register_planner(app,authorize,database,planner_today)
    from .retention import register_retention
    register_retention(app,authorize,database)
    @app.get("/api/v1/backups/latest")
    def last_backup():
        authorize()
        from .recovery import latest_backup_date
        try:
            return jsonify(date=latest_backup_date(originals.root.parent))
        except (KeyError,OSError,TypeError,ValueError):
            return jsonify(error="최근 백업 기록을 확인할 수 없습니다."),503

    @app.post("/api/v1/backups")
    def manual_backup():
        authorize()
        from .recovery import backup
        try:
            name=backup(root=originals.root.parent,database=database).name
        except (OSError,ValueError):
            return jsonify(error="백업을 검증하지 못했습니다. 원본 무결성과 남은 공간을 확인해 주세요."),503
        return jsonify(name=name),201
    from .export import register_export
    register_export(app,authorize,database,originals)
    return app
