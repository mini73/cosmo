import csv
import io
import json
import platform
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from .office import extract_office
from .media import agrees
from .followup import mail, msg, archive, captions, mobile_share

FOLLOWUP = {"gyeolshare":mobile_share, "eml":mail, "msg":msg, "zip":archive, "vtt":captions, "srt":captions}

BLOCK_LIMIT=10000
BYTE_LIMIT=4_000_000
FORMATS={"pdf","png","jpg","jpeg","webp","heic","hwp","hwpx","docx","pptx","xlsx","doc","ppt","xls","csv","txt","md","html","htm"}


def decode(raw):
    for enc in ("utf-8-sig","utf-16" if raw.startswith((b"\xff\xfe",b"\xfe\xff")) else "cp949","cp949"):
        try: return raw.decode(enc)
        except UnicodeError: continue
    raise ValueError("텍스트 인코딩 미확인")


def command(*args):
    try:
        return subprocess.run(args,check=True,capture_output=True,timeout=45).stdout
    except subprocess.TimeoutExpired as error:
        raise ValueError(f"{args[0]} 처리 시간 45초 초과") from error
    except subprocess.CalledProcessError as error:
        reason=error.stderr.lower()
        if b"password" in reason or b"encrypted" in reason:
            raise ValueError("암호로 잠긴 원본") from error
        raise ValueError(f"{args[0]} 변환 실패 (종료 {error.returncode})") from error


def tool_versions(ext):
    tools={"python":platform.python_version()}
    packages=[]
    if ext=="pdf": packages.append("poppler-utils")
    if ext in ("png","jpg","jpeg","heic","webp","pdf"): packages.extend(("python3-pil","tesseract-ocr"))
    if ext=="heic": packages.append("libheif-examples")
    if ext in ("doc","ppt","xls"): packages.append("libreoffice-core")
    if ext=="hwp": tools["hwplib"]="1.1.10"
    if packages and __import__("shutil").which("dpkg-query"):
        values=command("dpkg-query","-W",*packages).decode().splitlines()
        tools.update(dict(row.split("\t",1) for row in values))
    return tools


def extract(src,declared_mime=None):
    blocks=[]; omissions=[]; used=0
    def loss(message):
        if message not in omissions and len(omissions)<64: omissions.append(message)
    def emit(text,anchor,**metadata):
        nonlocal used
        if not text.strip() and not metadata: return
        used+=len(text.encode())+len(json.dumps([anchor,metadata],ensure_ascii=False).encode())+80
        if len(blocks)>=BLOCK_LIMIT or used>BYTE_LIMIT: raise ValueError("출력 블록·크기 한도 초과")
        blocks.append(dict(text=text,anchor=anchor,**metadata))
    ext=src.suffix[1:].lower()
    original_src=src
    original_ext=ext
    status="unsupported"
    if ext in FORMATS or ext in FOLLOWUP:
        try:
            if not agrees(ext,declared_mime): raise ValueError("선언 MIME과 파일 형식 불일치")
            with src.open("rb") as f: header=f.read(16)
            ole=b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
            if ext in ("docx","pptx","xlsx") and header.startswith(ole):
                import olefile
                with olefile.OleFileIO(src) as container:
                    if container.exists("EncryptedPackage"): raise ValueError("암호로 잠긴 원본")
                raise ValueError("선언 형식과 OLE 컨테이너가 일치하지 않습니다.")
            if ext in ("hwp","doc","ppt","xls") and not header.startswith(ole): raise ValueError("OLE 시그니처 불일치")
            with tempfile.TemporaryDirectory() as work:
                tmp=Path(work)
                if ext in ("doc","ppt","xls"):
                    new={"doc":"docx","ppt":"pptx","xls":"xlsx"}[ext]
                    user=tmp/"profile"/"user"
                    user.mkdir(parents=True)
                    (user/"registrymodifications.xcu").write_text(
                        '<oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting">'
                        '<prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item></oor:items>')
                    command("soffice","-env:UserInstallation="+(tmp/"profile").as_uri(),"--headless","--convert-to",new,"--outdir",str(tmp),str(src))
                    src=tmp/(src.stem+"."+new)
                    loss("구형 형식 변환본 기준 위치. 원본과의 일치 확인 필요")
                    ext=new
                if ext in FOLLOWUP:
                    FOLLOWUP[ext](src,emit,loss)
                elif ext in ("docx","pptx","xlsx","hwpx"):
                    extract_office(src,ext,emit,loss)
                    if original_ext=="doc":
                        from .legacy_table import recover_cells
                        recover_cells(original_src,blocks,BLOCK_LIMIT,BYTE_LIMIT)
                elif ext in ("txt","md","csv"):
                    if src.stat().st_size>16_000_000: raise ValueError("텍스트 처리 한도 16MB")
                    content=decode(src.read_bytes())
                    if "\x00" in content: raise ValueError("텍스트 시그니처 불일치")
                    if ext=="csv":
                        for r,row in enumerate(csv.reader(io.StringIO(content,newline="")),1):
                            for c,value in enumerate(row,1): emit(value,{"row":r,"column":c},empty=value=="")
                    else:
                        heading=None
                        paragraph=0
                        starts=True
                        for n,line in enumerate(content.splitlines(),1):
                            if not line.strip():
                                starts=True
                                continue
                            if ext=="md" and re.match("^#{1,6} ",line):
                                heading=line
                                starts=True
                            if starts: paragraph+=1
                            emit(line,{"line":n,"paragraph":paragraph,"section":heading})
                            starts=False
                elif ext in ("html","htm"):
                    from app.links import snapshot
                    if src.stat().st_size>2_000_000: raise ValueError("HTML 처리 한도 2MB")
                    title,paragraphs=snapshot(decode(src.read_bytes()))
                    if title: emit(title,{"title":True})
                    for i,paragraph in enumerate(paragraphs,1): emit(paragraph,{"paragraph":i})
                elif ext=="hwp":
                    result=command("java","-Xmx256m","-cp","/opt/hwp/*:/opt/hwp","ReadHwp",str(src))
                    import base64
                    for line in result.decode().splitlines():
                        anchor,data=line.split("\t",1)
                        emit(base64.b64decode(data).decode(),{"position":anchor})
                    loss("쪽수·도형 위치 미확인")
                else:
                    from .visual import visual
                    visual(src,ext,tmp,emit,loss)
            if not blocks: loss("인식된 본문 없음")
            status="partial" if omissions else "ready"
        except Exception as error:
            loss(str(error)[:300])
            status="partial" if blocks else "failed"
    else: loss("지원하지 않는 형식")
    return dict(status=status,format=original_ext,blocks=blocks,omissions=omissions,
                tool="gyeol-local-parser/1",versions=tool_versions(original_ext),limits={"blocks":BLOCK_LIMIT,"output_bytes":BYTE_LIMIT,"seconds":100})


if __name__=="__main__":
    print(json.dumps(extract(Path(sys.argv[1]),sys.argv[2] if len(sys.argv)>2 else None),ensure_ascii=False))
