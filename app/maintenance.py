from .retention import step

if __name__=="__main__":
    from time import sleep
    from .db import connect
    from .originals import Originals
    store=Originals("/state/originals")
    from .recovery import backup
    from datetime import datetime
    from zoneinfo import ZoneInfo
    last=None
    while True:
        day=datetime.now(ZoneInfo("Asia/Seoul")).date()
        if day!=last:
            try:backup("daily");last=day
            except (OSError,ValueError):print("일일 백업 검증 실패",flush=True)
        if not step(connect,store):sleep(2 if last==day else 60)
