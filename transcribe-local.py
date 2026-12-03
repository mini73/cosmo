"""Produce a local SRT sidecar from an explicitly selected PCM WAV."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile
import uuid
import wave

IMAGE = "ghcr.io/ggml-org/whisper.cpp@sha256:3afa525ac34bb60ca2e86936b56da0f282bd9d048d4b129f60d3495502e3c8af"


def transcribe(wav, model, output, language):
    if output.suffix.lower() != ".srt" or output.exists():
        raise ValueError("새 SRT 파일 경로가 필요합니다.")
    with wave.open(str(wav), "rb") as f:
        if (f.getframerate(),f.getnchannels(),f.getsampwidth()) != (16000,1,2) or not 0 < f.getnframes() <= 16000*300:
            raise ValueError("16kHz·모노·16비트 PCM WAV, 최대 5분")
    if not model.is_file() or not wav.is_file():
        raise ValueError("로컬 모델과 WAV 파일이 필요합니다.")
    name = "gyeol-asr-" + uuid.uuid4().hex
    args = ["docker","run","--name",name,"--rm","--pull","never","--platform","linux/amd64","--network","none",
            "--read-only","--cap-drop","ALL","--security-opt","no-new-privileges","--pids-limit","64",
            "--memory","4g","--cpus","4","--tmpfs","/tmp:size=16m","--user","65534:65534",
            "-v",str(wav.resolve())+":/input.wav:ro","-v",str(model.resolve())+":/model.bin:ro",
            "--entrypoint","sh",IMAGE,"-ec",
            'whisper-cli -m /model.bin -f /input.wav -l "$1" -t 4 -osrt -of /tmp/caption >&2; cat /tmp/caption.srt',
            "sh",language]
    try:
        result = subprocess.run(args,timeout=240,check=True,stdout=subprocess.PIPE)
    except subprocess.TimeoutExpired:
        subprocess.run(["docker","rm","-f",name],check=False)
        raise ValueError("전사 시간 한도 240초 초과") from None
    if b"-->" not in result.stdout:
        raise ValueError("시간 위치가 있는 자막을 얻지 못했습니다.")
    with tempfile.NamedTemporaryFile(dir=output.parent) as temp:
        temp.write(result.stdout)
        temp.flush()
        os.link(temp.name,output)


if __name__ == "__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    for item in ("wav","model","output"): cli.add_argument(item,type=Path)
    cli.add_argument("--language",choices=("ko","en"),required=True)
    transcribe(**vars(cli.parse_args()))
