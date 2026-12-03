import hashlib
import http.client
import json
from flask import jsonify,request
from .db import connect


def broker(action,data):
    conn=http.client.HTTPConnection("subscription",8080,timeout=45)
    try:
        conn.request("POST","/"+action,json.dumps(data),{"Content-Type":"application/json"})
        response=conn.getresponse()
        limit = 256 * 1024 if action == "generate" else 16384
        raw = response.read(limit + 1)
        if len(raw) > limit: return {"error":"응답 크기를 확인해 주세요."},422
        return json.loads(raw),response.status
    except (OSError,ValueError,http.client.HTTPException):
        return {"error":"로컬 구독 연결 서비스를 확인해 주세요."},503
    finally:conn.close()


def register_subscription(app,authorize,call=broker,database=connect):
    @app.post("/api/v1/subscription/<action>")
    def subscription(action):
        token=authorize()
        if action not in ("state","start","finish"):return jsonify(error="지원하지 않는 요청입니다."),404
        args=request.get_json()
        if not isinstance(args,dict):return jsonify(error="잘못된 로그인 요청입니다."),400
        owner=hashlib.sha256(("oauth/"+token).encode()).hexdigest()
        body,status=call(action,dict(owner=owner,args=args))
        if action == "start" and status == 200 and body.pop("existing_registration", True):
            # Commit the hold before the browser receives the authorization URL.
            with database() as db:
                db.execute("""UPDATE assistant_settings SET wait_reason='수동 재개 필요',
                    policy_revision=policy_revision+1 WHERE id=1""")
        return jsonify(body),status

    @app.get("/auth/callback")
    def subscription_callback():
        response=app.send_static_file("subscription-callback.html")
        response.headers["Referrer-Policy"]="no-referrer"
        return response
