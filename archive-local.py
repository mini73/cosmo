"""Encrypt a local snapshot to a recipient's public certificate, or decrypt to a new directory."""
import argparse
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile

def encrypt(project,snapshot,certificate,out):
    if not re.fullmatch(r"(manual-[a-f0-9-]{36}|daily-\d{4}-\d\d-\d\d)",snapshot):raise ValueError("백업 이름 오류")
    with tempfile.NamedTemporaryFile(dir=out.parent) as tmp:
        with subprocess.Popen(["docker","compose","-p",project,"exec","-T","web-api","tar","-C","/state/backups","-cf","-",snapshot],stdout=subprocess.PIPE) as tar:
            subprocess.run(["openssl","cms","-encrypt","-binary","-aes-256-gcm","-outform","DER",str(certificate)],stdin=tar.stdout,stdout=tmp,check=True)
            if tar.wait():raise ValueError("백업 읽기 실패")
        tmp.flush();os.fsync(tmp.fileno());os.link(tmp.name,out)

def decrypt(source,key,out):
    if out.exists():raise ValueError("새 복구 디렉터리가 필요합니다.")
    with tempfile.TemporaryFile(dir=out.parent) as plain:
        subprocess.run(["openssl","cms","-decrypt","-binary","-inform","DER","-in",str(source),"-inkey",str(key)],stdout=plain,check=True)
        plain.seek(0)
        with tempfile.TemporaryDirectory(dir=out.parent) as tmp,tarfile.open(fileobj=plain) as archive:
            dest=Path(tmp)/"restored";dest.mkdir(mode=0o700)
            for entry in archive:
                if not (entry.isfile() or entry.isdir()):raise ValueError("지원하지 않는 백업 항목")
                archive.extract(entry,dest,filter="data")
            dest.rename(out)

if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cmd=cli.add_subparsers(dest="action",required=True)
    enc=cmd.add_parser("encrypt")
    for k in ["project","snapshot"]:enc.add_argument(k)
    for k in ["certificate","out"]:enc.add_argument(k,type=Path)
    dec=cmd.add_parser("decrypt")
    for k in ["source","key","out"]:dec.add_argument(k,type=Path)
    opts=vars(cli.parse_args());action=opts.pop("action");os.umask(0o077)
    (encrypt if action=="encrypt" else decrypt)(**opts)
