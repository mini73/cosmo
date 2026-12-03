import re
from email import policy
from email.parser import BytesParser
from pathlib import PurePosixPath
from zipfile import ZipFile


def mail(src, emit, loss):
    if src.stat().st_size > 16_000_000:
        raise ValueError("메일 처리 한도 16MB")
    with src.open("rb") as f:
        message = BytesParser(policy=policy.default).parse(f)
    for key in ("Subject", "From", "To", "Date", "Message-ID"):
        for value in message.get_all(key, []):
            emit(str(value), {"header": key})
    def visit(part, path):
        if part.defects:
            loss("메일 MIME 구조 일부 미확인")
        name = part.get_filename()
        anchor = {"part": path}
        if name or part.get_content_disposition() == "attachment":
            emit(name or "이름 없는 첨부", dict(anchor, attachment=name or "attachment"))
        elif part.is_multipart():
            for n, child in enumerate(part.iter_parts(), 1):
                visit(child, path + "." + str(n))
        elif part.get_content_type() == "text/html":
            from app.links import snapshot
            title, paragraphs = snapshot(part.get_content())
            emit("\n".join(filter(None, [title, *paragraphs])), anchor)
        elif part.get_content_type() == "text/plain":
            emit(part.get_content(), anchor)
        else:
            loss("미지원 MIME 본문")
    visit(message, "1")


def msg(src, emit, loss):
    import olefile
    with olefile.OleFileIO(src) as compound:
        def value(storage, prop):
            for kind, encoding in (("001F", "utf-16le"), ("001E", "ascii")):
                path = [*storage, "__substg1.0_" + prop + kind]
                if compound.exists(path):
                    if compound.get_size(path) > 4_000_000:
                        raise ValueError("MSG 속성 크기 한도 초과")
                    return compound.openstream(path).read().decode(encoding).rstrip("\x00")
            return ""
        for prop, label in (("0037","제목"), ("0C1A","보낸 사람"), ("1000","본문")):
            emit(value([], prop), {"property": prop, "field": label})
        for storage in compound.listdir(streams=False, storages=True):
            if len(storage) == 1 and storage[0].startswith("__attach_version1.0_"):
                name = value(storage, "3707") or value(storage, "3704") or "이름 없는 첨부"
                emit(name, {"attachment": name, "storage": storage[0]})
        loss("MSG 일반 텍스트·첨부 목록 기준. 서식·첨부 내용 미변환")


def supported_member(name):
    from .extract import FORMATS
    return PurePosixPath(name).suffix.lower()[1:] in FORMATS | {"vtt","srt","eml","msg"}


def archive(src, emit, loss):
    with ZipFile(src) as z:
        entries = z.infolist()
        if len(entries) > 200 or sum(x.file_size for x in entries) > 16_000_000:
            raise ValueError("ZIP 항목·크기 한도 초과")
        seen = set()
        for entry in entries:
            if entry.is_dir():
                continue
            path = PurePosixPath(entry.filename)
            if (path.is_absolute() or any(p in (".", "..", "") for p in entry.filename.split("/"))
                or re.search(r"[\\:\x00-\x1f]", entry.filename)
                or entry.filename in seen or entry.flag_bits & 1
                or (entry.external_attr >> 28) not in (0,8)):
                raise ValueError("ZIP 내부 경로·중복·특수 항목 확인 필요")
            seen.add(entry.filename)
        for entry in entries:
            if entry.is_dir(): continue
            path = PurePosixPath(entry.filename)
            anchor = {"member":entry.filename, "collectible":supported_member(entry.filename) and entry.file_size <= 4_000_000}
            emit(entry.filename, anchor)
            if path.suffix.lower() in (".txt",".md",".csv") and entry.file_size <= 1_000_000:
                from .extract import decode
                emit(decode(z.read(entry)), anchor)
            else:
                loss("본문 미추출 항목 있음. 중첩 압축은 펼치지 않음")


def captions(src, emit, loss):
    if src.stat().st_size > 4_000_000:
        raise ValueError("자막 처리 한도 4MB")
    from app.links import caption_cues
    for _, text, anchor in caption_cues(src.read_text(encoding="utf-8-sig"), loss):
        emit(text, anchor)


def member_bytes(src, anchor):
    ext = src.suffix.lower()
    if ext == ".zip":
        archive(src, lambda *args: None, lambda *args: None)
        with ZipFile(src) as z:
            item = z.getinfo(anchor["member"])
            if not supported_member(item.filename) or item.file_size > 4_000_000 or item.is_dir():
                raise ValueError("개별 항목 한도 4MB")
            return z.read(item)
    if ext == ".eml" and src.stat().st_size <= 16_000_000:
        with src.open("rb") as f:
            part = BytesParser(policy=policy.default).parse(f)
        for index in anchor["part"].split(".")[1:]:
            part = list(part.iter_parts())[int(index)-1]
        data = part.get_payload(decode=True)
        if not isinstance(data,bytes) or len(data)>4_000_000:
            raise ValueError("첨부 파일 디코딩·크기 확인 필요")
        return data
    if ext == ".msg":
        import olefile
        with olefile.OleFileIO(src) as compound:
            prop = [anchor["storage"], "__substg1.0_37010102"]
            if not compound.exists(prop) or compound.get_size(prop)>4_000_000:
                raise ValueError("내장 메시지 또는 크기 한도 초과")
            return compound.openstream(prop).read()
    raise ValueError("지원하지 않는 내부 항목")


def mobile_share(src, emit, loss):
    import json
    from urllib.parse import urlsplit
    if src.stat().st_size > 1_000_000:
        raise ValueError("모바일 공유 파일 한도 1MB")
    data = json.loads(src.read_text(encoding="utf-8-sig"))
    if not isinstance(data,dict) or set(data)!={"format","title","url","text"} or data["format"]!="gyeol-share-1":
        raise ValueError("모바일 공유 형식 확인 필요")
    if not all(isinstance(v,str) for v in data.values()) or len(data["title"])>255:
        raise ValueError("제목 또는 공유 본문 형식 확인 필요")
    url = urlsplit(data["url"])
    if url.scheme not in ("http","https") or not url.hostname or url.username or url.password:
        raise ValueError("공개 출처 URL 형식 확인 필요")
    for field in ("title","url","text"):
        emit(data[field], {"field":field})
