"""Single-owner browser registration. Credentials live only in the broker process."""
import base64
import hashlib
import os
import re
import secrets
import threading
import time
from tempfile import NamedTemporaryFile
from uuid import UUID, uuid4
from urllib.error import HTTPError
from urllib.parse import urlencode

ISSUER = "https://auth.openai.com"
RESOURCE = "https://api.openai.com/v1"
CALLBACK = "http://127.0.0.1:8765/auth/callback"
PLAN = "chatgpt.tokens.use.direct"


def host_identifier(registration):
    if registration is None:
        return uuid4().urn
    path = registration.with_name("host-id")
    if not path.exists():
        # Publish a complete ID once, even when two processes start together.
        with NamedTemporaryFile(dir=path.parent, mode="w") as tmp:
            tmp.write(uuid4().urn)
            tmp.flush()
            os.fsync(tmp.fileno())
            try:
                os.link(tmp.name, path)
            except FileExistsError:
                pass
    value = path.read_text().strip()
    parsed = UUID(value)
    if parsed.version != 4 or parsed.urn != value:
        raise ValueError("설치 식별자를 확인할 수 없습니다.")
    return value


class AuthenticationExpired(Exception):
    pass


class DuplicateDispatch(Exception): pass


class Connection:
    def __init__(self, provider, clock=time.monotonic, registration=None, *, cost_controls=None, send=None, model=None):
        self.provider = provider
        self.clock = clock
        self.host_id = host_identifier(registration)
        self.cost_controls = cost_controls
        self.send = send
        self.model = model
        self.session = None
        self.policy_epoch = 0
        self.dispatched = set()
        self.registration = registration
        self.lock = threading.RLock()
        self.pending = self.credentials = None
        self.client = registration.read_text().strip() if registration and registration.exists() else None
        self.expires = 0

    def status(self):
        with self.lock:
            connected = self.credentials is not None and self.expires > self.clock()
            return dict(connected=connected, plan_granted=bool(connected and self.credentials["plan"] is True),
                        requires_signin=bool(self.credentials and not connected), inference_enabled=False)

    def eligibility(self):
        """Only a server-side evidence provider can authorize the current login."""
        with self.lock:
            if not self.status()["plan_granted"] or not (self.cost_controls and self.send and self.model):
                return {}
            evidence = self.cost_controls(self.client, self.session)
            if not isinstance(evidence, dict) or not all(evidence.get(k) is True for k in
                    ("included_only", "credits_disabled", "auto_buy_disabled")):
                return {}
            return {"session": self.session, "model": self.model, "policy_epoch": self.policy_epoch}

    def invalidate_dispatches(self):
        with self.lock:
            self.policy_epoch += 1
            self.dispatched.clear()

    def generate(self, binding, request_id, body):
        with self.lock:
            current = self.eligibility()
            if not current or binding != current or body.get("model") != current["model"]:
                raise PermissionError("구독 사용 조건을 확인할 수 없습니다.")
            if not isinstance(request_id, str) or not re.fullmatch(r"[0-9a-f]{32}", request_id):
                raise ValueError("잘못된 요청 식별자")
            if request_id in self.dispatched:
                raise DuplicateDispatch()
            self.dispatched.add(request_id)
            credentials = self.credentials
        try:
            return self.send(credentials["token"], body)
        except HTTPError as error:
            error.close()
            if error.code != 401:
                raise
            with self.lock:
                if self.credentials is not credentials:
                    raise PermissionError("요청의 인증 세션이 변경되었습니다.") from error
                self.expires = 0
            raise AuthenticationExpired() from error

    def start(self, owner):
        with self.lock:
            if self.status()["connected"]:
                raise ValueError("먼저 현재 연결을 해제해 주세요.")
            endpoint = self.provider.authorization()
            state, nonce, verifier = (secrets.token_urlsafe(32) for _ in range(3))
            self.pending = (owner, state, nonce, verifier, self.clock()+600)
            challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
            params = dict(client_id=self.client or "dynamic_agent_client", response_type="code", redirect_uri=CALLBACK,
                          ext_agent_host_id=self.host_id, scope="openid profile email offline_access resource.invoke "+PLAN, resource=RESOURCE,
                          state=state, nonce=nonce, code_challenge=challenge, code_challenge_method="S256")
            if not self.client: params["agent_name_hint"]="Cosmo"
            return endpoint+"?"+urlencode(params)

    def finish(self, owner, args):
        with self.lock:
            state = args.get("state")
            if not self.pending or not isinstance(state,str) or not state.isascii():
                raise ValueError("로그인 요청을 다시 시작해 주세요.")
            expected_owner, expected_state, nonce, verifier, until = self.pending
            if owner!=expected_owner or not secrets.compare_digest(state,expected_state) or self.clock()>=until:
                raise ValueError("로그인 세션이 일치하지 않거나 만료되었습니다.")
            self.pending=None
            if args.get("error")=="access_denied":
                return dict(cancelled=True)
            if "error" in args:
                raise ValueError("인증 서비스에서 연결을 완료하지 못했습니다.")
            client=args.get("client_id",self.client)
            code=args.get("code")
            if (not isinstance(client,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,200}",client)
                    or client=="dynamic_agent_client" or (self.client and client!=self.client)
                    or not isinstance(code,str) or not 0<len(code)<=4096):
                raise ValueError("로그인 등록 결과를 확인할 수 없습니다.")
            credentials=self.provider.exchange(code,client,verifier,nonce)
            if self.registration:
                temp=self.registration.with_suffix(".tmp")
                temp.write_text(client)
                temp.replace(self.registration)
            self.client=client
            self.dispatched.clear()
            self.session=secrets.token_urlsafe(24)
            self.credentials=credentials
            self.expires=self.clock()+credentials["duration"]
            return self.status()

    def renew(self):
        with self.lock:
            if not self.credentials or not self.credentials.get("refresh"):
                raise ValueError("다시 로그인해 주세요.")
            # A failed or ambiguous rotation must not authorize more requests.
            self.expires=0
            self.invalidate_dispatches()
            updated=self.provider.refresh(self.credentials,self.client)
            self.credentials=updated
            self.expires=self.clock()+updated["duration"]
            return self.status()

    def disconnect(self):
        with self.lock:
            self.pending=None
            credentials=self.credentials
            self.credentials=None
            revoked=None
            if credentials:
                try:
                    revoked=bool(self.provider.revoke(credentials,self.client))
                except (OSError,ValueError,KeyError):
                    revoked=False
            return dict(self.status(),revoked=revoked)
