"""Run inside the auth container. Only synthetic keys and tokens are used."""
import json
import time

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from app.subscription import ISSUER,PLAN,Connection
from app.subscription_service import OpenAIIdentity
from urllib.parse import urlsplit,parse_qs

key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
public=json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
public.update(kid="fixture",use="sig")
class Fixture(OpenAIIdentity):
    wrong_nonce=False
    def remote(self,url,form=None,empty=False):
        if url.endswith("openid-configuration"):
            return dict(issuer=ISSUER,authorization_endpoint=ISSUER+"/authorize",token_endpoint=ISSUER+"/token",jwks_uri=ISSUER+"/keys",revocation_endpoint=ISSUER+"/revoke")
        if url.endswith("/keys"):return {"keys":[public]}
        if url.endswith("revoke"):
            assert form["token"]=="rotated" and form["token_type_hint"]=="refresh_token"
            return
        if form["grant_type"]=="refresh_token":
            assert form["refresh_token"]=="initial" and "scope" not in form
            return dict(access_token="renewed",refresh_token="rotated",expires_in=50,token_type="bearer")
        assert form["grant_type"]=="authorization_code"
        claims=dict(sub="fixture",iat=int(time.time()),exp=int(time.time())+300,iss=ISSUER,
                    aud=form["client_id"],nonce="other" if self.wrong_nonce else self.nonce)
        identity=jwt.encode(claims,key,algorithm="RS256",headers=dict(kid="fixture"))
        return dict(id_token=identity,access_token="fixture",token_type="bearer",expires_in=300,scope=PLAN+" resource.invoke",refresh_token="initial")

provider=Fixture()
link=Connection(provider)
def attempt():
    query=parse_qs(urlsplit(link.start("owner")).query)
    provider.nonce=query["nonce"][0]
    return link.finish("owner",dict(state=query["state"][0],client_id="fixture",code="fixture"))
assert attempt()["plan_granted"] and not link.status()["inference_enabled"]
assert link.renew()["plan_granted"]
assert link.disconnect()["revoked"]
provider.wrong_nonce=True
try:attempt()
except ValueError:pass
else:raise AssertionError("mismatched nonce accepted")
assert not link.status()["connected"]
print("Synthetic signed identity verified, plan permission displayed, inference disabled, disconnect and invalid nonce rejection passed")
