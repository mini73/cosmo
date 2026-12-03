import hashlib
import os
import tempfile
from pathlib import Path
from .intake import ManifestError


class Originals:
    def __init__(self, root):
        self.root = Path(root)

    def path(self, sha):
        return self.root / sha

    def publish(self, stream, size, expected):
        self.root.mkdir(parents=True, exist_ok=True)
        digest = hashlib.sha256()
        count = 0
        with tempfile.NamedTemporaryFile(dir=self.root, prefix=".pending-") as tmp:
            while chunk := stream.read(1024 * 1024):
                count += len(chunk)
                if count > size:
                    raise ManifestError("선언한 크기를 초과했습니다.", 413)
                digest.update(chunk)
                tmp.write(chunk)
            if count != size or digest.hexdigest() != expected:
                raise ManifestError("원본의 크기 또는 해시가 일치하지 않습니다.", 422)
            tmp.flush()
            os.fsync(tmp.fileno())
            target = self.path(expected)
            try:
                os.link(tmp.name, target)
            except FileExistsError:
                with target.open("rb") as prior:
                    if hashlib.file_digest(prior, "sha256").hexdigest() != expected:
                        raise OSError("기존 원본 해시 불일치")
            directory = os.open(self.root, os.O_RDONLY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)

    def inspect(self, sha, referenced):
        from uuid import uuid4
        path = self.path(sha)
        if not path.exists():
            return "missing"
        with path.open("rb") as source:
            actual = hashlib.file_digest(source, "sha256").hexdigest()
        if actual != sha:
            quarantine = self.root / "quarantine"
            quarantine.mkdir(exist_ok=True)
            path.rename(quarantine / f"{sha}-{uuid4().hex}")
            return "quarantined"
        return "ready" if referenced else "orphan"
