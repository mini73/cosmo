"""Authentication-only egress. No document mounts, inference endpoint, or API key."""
import json
from pathlib import Path
from urllib.parse import urlencode,urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

import jwt
from flask import Flask,jsonify,request

from .lens_sender import QuotaLimit, completed_part
from .subscription import CALLBACK,ISSUER,PLAN,RESOURCE,AuthenticationExpired,Connection,DuplicateDispatch


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args): return None


class OpenAIIdentity:
    def __init__(self):
        self.client=build_opener(NoRedirect())

    def remote(self,url,form=None,empty=False):
        parts=urlsplit(url)
        if (parts.scheme,parts.netloc)!=("https","auth.openai.com"):
            raise ValueError("공식 인증 주소를 확인할 수 없습니다.")
        data=urlencode(form).encode() if form is not None else None
        with self.client.open(Request(url,data=data),timeout=10) as response:
            if empty: return None
            raw=response.read(256001)
            if len(raw)>256000: raise ValueError("응답 크기 초과")
            return json.loads(raw)

    def metadata(self):
        data=self.remote(ISSUER+"/.well-known/openid-configuration")
        if data["issuer"]!=ISSUER: raise ValueError("공식 발급자 불일치")
        return data

    def authorization(self):
        url=self.metadata()["authorization_endpoint"]
        if urlsplit(url).netloc!="auth.openai.com" or urlsplit(url).scheme!="https":
            raise ValueError("승인 주소 불일치")
        return url

    def exchange(self,code,client,verifier,nonce):
        meta=self.metadata()
        result=self.remote(meta["token_endpoint"],dict(grant_type="authorization_code",code=code,
            client_id=client,code_verifier=verifier,resource=RESOURCE,redirect_uri=CALLBACK))
        subject=self.subject(meta,result["id_token"],client,nonce)
        return self.credentials(result,subject)

    def subject(self,meta,identity,client,nonce=None):
        kid=jwt.get_unverified_header(identity)["kid"]
        keys=self.remote(meta["jwks_uri"])["keys"]
        key,=[k for k in keys if k.get("kid")==kid and k.get("kty")=="RSA" and k.get("use","sig")=="sig"]
        claims=jwt.decode(identity,jwt.PyJWK.from_dict(key,algorithm="RS256").key,algorithms=["RS256"],
                         issuer=ISSUER,audience=client,options={"require":["sub","iat","exp","iss","aud"]})
        if ((nonce is not None and claims.get("nonce")!=nonce) or not claims["sub"] or claims.get("azp",client)!=client
                or (isinstance(claims["aud"],list) and len(claims["aud"])>1 and claims.get("azp")!=client)):
            raise ValueError("로그인 응답 검증 실패")
        return claims["sub"]

    @staticmethod
    def credentials(result,subject):
        if (result["token_type"].lower()!="bearer" or type(result["expires_in"]) is not int or result["expires_in"]<=0
                or not isinstance(result["access_token"],str) or not result["access_token"]):
            raise ValueError("인증 응답 불완전")
        return dict(subject=subject,token=result["access_token"],refresh=result.get("refresh_token"),duration=result["expires_in"],
                    plan={PLAN, "resource.invoke"}.issubset(result["scope"].split()))

    def refresh(self,previous,client):
        meta=self.metadata()
        result=self.remote(meta["token_endpoint"],dict(grant_type="refresh_token",client_id=client,
            refresh_token=previous["refresh"],resource=RESOURCE))
        subject=previous["subject"]
        if "id_token" in result and self.subject(meta,result["id_token"],client)!=subject:
            raise ValueError("갱신된 계정을 확인할 수 없습니다.")
        result.setdefault("scope", PLAN+" resource.invoke" if previous["plan"] else "")
        updated=self.credentials(result,subject)
        updated["plan"]=previous["plan"] and updated["plan"]
        updated["refresh"]=result.get("refresh_token", previous["refresh"])
        if not isinstance(updated["refresh"],str) or not updated["refresh"]:
            raise ValueError("갱신 자격을 확인할 수 없습니다.")
        return updated

    def revoke(self,credentials,client):
        endpoint=self.metadata().get("revocation_endpoint")
        if endpoint:
            self.remote(endpoint,dict(token=credentials["refresh"] or credentials["token"],client_id=client,
                        token_type_hint="refresh_token" if credentials["refresh"] else "access_token"),empty=True)
            return True
        return False


def create_service(connection=None):
    service=Flask(__name__)
    service.config["MAX_CONTENT_LENGTH"]=8192
    connection=connection or Connection(OpenAIIdentity(),registration=Path("/registration/client"))
    @service.post("/<action>")
    def handle(action):
        if action == "generate":
            request.max_content_length = 8 * 1024 * 1024
        data=request.get_json()
        try:
            if action == "invalidate":
                connection.invalidate_dispatches()
                return jsonify(invalidated=True)
            if action == "eligibility": return jsonify(connection.eligibility())
            if action == "generate":
                stream = connection.generate(data["binding"], data["request_id"], data["body"])
                try:
                    return jsonify(completed_part(stream))
                except (ValueError, TypeError, KeyError, AttributeError):
                    return jsonify(error="검증 가능한 완료 응답이 없습니다."),422
            if action=="state": return jsonify(connection.status())
            if action=="start": return jsonify(url=connection.start(data["owner"]), existing_registration=connection.client is not None)
            if action=="finish": return jsonify(connection.finish(data["owner"],data["args"]))
            if action=="renew": return jsonify(connection.renew())
            if action=="disconnect": return jsonify(connection.disconnect())
        except AuthenticationExpired:
            return jsonify(error="재인증 필요"),401
        except DuplicateDispatch:
            return jsonify(error="이미 접수한 요청입니다."),409
        except QuotaLimit:
            return jsonify(error="구독 한도 대기"),429
        except PermissionError:
            return jsonify(error="구독 사용 조건을 확인할 수 없습니다."),403
        except (TimeoutError, ConnectionError):
            return jsonify(error="연결 중단"),503
        except (OSError,ValueError,KeyError,TypeError,AttributeError,jwt.PyJWTError):
            return jsonify(error="인증이 취소되었거나 응답을 검증하지 못했습니다. 다시 시도해 주세요."),400
        return jsonify(error="지원하지 않는 인증 작업입니다."),404
    return service
