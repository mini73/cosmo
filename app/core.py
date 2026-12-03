def readiness(inspect):
    checks = inspect()
    storage_ready = all(checks[name] for name in ("volume", "space", "schema"))
    if not storage_ready:
        state = "저장 불가"
    elif not all(checks.values()):
        state = "일부 기능 제한"
    else:
        state = "준비됨"
    advice = {
        "volume": "볼륨 쓰기 권한을 확인하세요.", "space": "저장 공간을 확보하세요.",
        "schema": "DB 연결과 스키마를 확인하세요.", "worker": "워커를 다시 시작하세요.",
        "parser": "파서 준비 상태를 확인하세요.", "index": "색인 준비 상태를 확인하세요."
    }
    return {"state": state, "checks": checks,
            "actions": [advice[name] for name, ok in checks.items() if not ok]}


def capability_checks(worker_fresh, parser_ready, vector_available, index_published):
    return {"worker": worker_fresh,
            "parser": worker_fresh and parser_ready,
            "index": vector_available and index_published}
