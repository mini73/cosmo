import hashlib

def memberships(fields):
    roots=fields.get("classification") or []
    subs=list(dict.fromkeys(v for key in ("courses","projects","topics","bundles") for v in fields.get(key,[])))
    if not roots:return [[s] for s in subs] or [["미분류"]]
    return [[r,s] for r in roots for s in subs if r!=s] + [[r] for r in roots if not any(s!=r for s in subs)]

def coordinate(key,generation):
    d=hashlib.md5(f"{key}:{generation}".encode(),usedforsecurity=False).digest()
    return [(n-127.5)/12 for n in d[:3]]
