"""Local, single-worker identity trial. No inference transport is configured."""
import secrets
from pathlib import Path
from urllib.parse import urlsplit

import jwt
from flask import Flask, redirect, render_template_string, request, session

from app import subscription, subscription_service

BASE = "http://127.0.0.1:18767"
HOST = urlsplit(BASE).netloc
PAGE = """<!doctype html><html lang="ko"><meta charset="utf-8"><title>Cosmo 인증 시험</title>
<h1>45일차 갱신·철회 시험</h1><p>{{ message }}</p>
{% if action %}<form action="{{ action }}" method="post">
<input type="hidden" name="csrf" value="{{ csrf }}"><button>{{ button }}</button></form>
{% else %}<p><a href="/">시험 첫 화면</a></p>{% endif %}</html>"""
ERRORS = (ValueError, OSError, KeyError, TypeError, jwt.PyJWTError)


def create_trial(link):
    app = Flask(__name__)
    app.secret_key = secrets.token_bytes(32)
    app.config.update(SESSION_COOKIE_NAME="cosmo_renew_trial_18767", SESSION_COOKIE_SAMESITE="Lax",
                      MAX_CONTENT_LENGTH=8192)
    verified_owner = None

    def page(message, status=200, action=None, button=None):
        return render_template_string(PAGE, message=message, action=action, button=button,
                                      csrf=session.get("csrf")), status

    @app.before_request
    def check_request():
        if request.host != HOST:
            return "시험 주소가 다릅니다.", 403
        if request.method == "POST":
            csrf = session.get("csrf")
            value = request.form.get("csrf", "")
            if request.headers.get("Origin") not in (BASE, "null", None):
                return page("다른 사이트에서 보낸 요청입니다. 시험 첫 화면에서 다시 시도해 주세요.", 403)
            if not csrf or not value.isascii() or not secrets.compare_digest(csrf, value):
                return page("이 브라우저의 시험 양식을 확인할 수 없습니다. 시험 첫 화면을 열어 주세요.", 403)

    @app.after_request
    def headers(response):
        response.headers.update({"Cache-Control": "no-store", "Referrer-Policy": "same-origin",
                                 "Content-Security-Policy": "default-src 'none'; base-uri 'none'; "
                                 "form-action 'self' https://auth.openai.com; frame-ancestors 'none'"})
        return response

    @app.get("/")
    def home():
        session.setdefault("owner", secrets.token_urlsafe(32))
        session.setdefault("csrf", secrets.token_urlsafe(32))
        if session.get("result"):
            return page(session["result"])
        with link.lock:
            if verified_owner == session["owner"]:
                return page("연결한 세션을 한 번 갱신한 뒤 철회를 요청합니다.",
                            action="/verify", button="이번 시험 세션 갱신 후 철회")
        return page("시험용 계정을 연결해 주세요. 모델 호출과 문서 전송은 0회입니다.",
                    action="/start", button="시험 세션 연결")

    @app.post("/start")
    def start():
        try:
            return redirect(link.start(session["owner"]), 303)
        except ERRORS:
            return page("시험 연결을 시작할 수 없습니다. 이미 연결한 브라우저가 있다면 그 탭을 사용해 주세요.", 409)

    @app.get("/auth/callback")
    def callback():
        nonlocal verified_owner
        if not session.get("owner"):
            return page("로그인을 시작한 브라우저 세션을 찾지 못했습니다.", 409)
        with link.lock:
            try:
                result = link.finish(session["owner"], request.args)
            except ERRORS:
                return page("인증 응답을 확인하지 못했습니다. 시험 첫 화면에서 다시 연결해 주세요.", 400)
            if result.get("cancelled"):
                return page("시험 연결을 취소했습니다.")
            verified_owner = session["owner"]
        return redirect("/", 303)

    @app.post("/verify")
    def verify():
        nonlocal verified_owner
        with link.lock:
            if session.get("result"):
                return redirect("/", 303)
            if not verified_owner or verified_owner != session.get("owner"):
                return page("이 브라우저에 연결된 시험 계정이 없습니다. 시험 첫 화면에서 연결해 주세요.", 409)
            try:
                renewed = link.renew()["plan_granted"]
            except ERRORS:
                renewed = False
            ended = link.disconnect()
            verified_owner = None
            session["result"] = ("구독 권한 갱신 " + ("확인" if renewed else "미확인")
                                 + " · 공식 철회 응답 " + ("확인" if ended["revoked"] else "미확인")
                                 + " · 로컬 세션 종료 · 모델 호출 0회")
        return redirect("/", 303)
    return app


def serve():
    subscription.CALLBACK = subscription_service.CALLBACK = BASE + "/auth/callback"
    for name in ("client", "host-id"):
        (Path("/tmp") / name).write_bytes((Path("/registration") / name).read_bytes())
    return create_trial(subscription.Connection(subscription_service.OpenAIIdentity(),
                                                registration=Path("/tmp/client")))
