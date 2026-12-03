"""Read-only local inbox. Run interactively with the optional watch Compose file."""
import getpass
import hashlib
import http.client
import json
import os
import sqlite3
import stat
import tempfile
import time
from http.cookies import SimpleCookie

from .intake import FILE_LIMIT, ManifestError, validate_manifest


def signature(info):
    return str((info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns))


def scan(folder, db, receive):
    db.execute("CREATE TABLE IF NOT EXISTS seen(path TEXT PRIMARY KEY, signature TEXT, done INTEGER)")
    for parent, directories, names, directory in os.fwalk(folder, follow_symlinks=False):
        directories[:] = [name for name in directories if not name.startswith(".")]
        for name in sorted(names):
            if name.startswith((".", "~$")) or name.endswith((".part", ".tmp", ".crdownload", ".ready")):
                continue
            rel = os.path.relpath(os.path.join(parent, name), folder)
            key = hashlib.sha256(os.fsencode(rel)).hexdigest()
            try:
                info = os.stat(name, dir_fd=directory, follow_symlinks=False)
            except (FileNotFoundError, PermissionError):
                continue
            if not stat.S_ISREG(info.st_mode) or info.st_size > FILE_LIMIT:
                continue
            stamp = signature(info)
            row = db.execute("SELECT signature,done FROM seen WHERE path=?", (key,)).fetchone()
            if not row or row[0] != stamp:
                with db:
                    db.execute("INSERT OR REPLACE INTO seen VALUES(?,?,0)", (key, stamp))
                continue
            if row[1]:
                continue
            try:
                fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
            except OSError:
                continue
            with os.fdopen(fd, "rb") as source, tempfile.TemporaryFile() as snapshot:
                if signature(os.fstat(fd)) != stamp:
                    continue
                digest = hashlib.sha256()
                while snapshot.tell() <= info.st_size:
                    chunk = source.read(min(1 << 20, info.st_size + 1 - snapshot.tell()))
                    if not chunk:
                        break
                    digest.update(chunk)
                    snapshot.write(chunk)
                if signature(os.fstat(fd)) != stamp or snapshot.tell() != info.st_size:
                    continue
                sha = digest.hexdigest()
                # A quiet interval alone cannot distinguish a paused writer.
                try:
                    marker_fd = os.open(name + ".ready", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
                except OSError:
                    continue
                with os.fdopen(marker_fd, "rb") as marker:
                    if not stat.S_ISREG(os.fstat(marker_fd).st_mode) or marker.read(66).strip() != sha.encode():
                        continue
                item = dict(name=name, path=rel, size=info.st_size, sha256=sha,
                            key=hashlib.sha256((key + sha).encode()).hexdigest())
                try:
                    validate_manifest([item])
                except ManifestError:
                    continue
                snapshot.seek(0)
                receive(item, snapshot)
            with db:
                db.execute("UPDATE seen SET done=1 WHERE path=? AND signature=?", (key, stamp))


class LocalIntake:
    def __init__(self, password):
        self.headers = {"Host": "127.0.0.1:8765", "Origin": "http://127.0.0.1:8765"}
        response, result = self.post("/login", {"password": password})
        cookie = SimpleCookie(response.getheader("Set-Cookie"))
        self.headers.update({"Cookie": "gyeol_session=" + cookie["gyeol_session"].value,
                             "X-CSRF-Token": result["csrf"]})

    def post(self, path, data, size=None):
        headers = dict(self.headers)
        if size is None:
            data = json.dumps(data).encode()
            headers["Content-Type"] = "application/json"
        else:
            headers.update({"Content-Type": "application/octet-stream", "Content-Length": str(size)})
        conn = http.client.HTTPConnection("127.0.0.1", 8080, timeout=180)
        try:
            conn.request("POST", path, data, headers)
            response = conn.getresponse()
            raw = response.read()
            if response.status >= 300:
                raise RuntimeError(f"로컬 수집 중단 (HTTP {response.status})")
            return response, json.loads(raw)
        finally:
            conn.close()

    def __call__(self, item, stream):
        batch = "watch-" + item["key"]
        self.post("/api/v1/batches", {"key": batch, "files": [item]})
        self.post(f"/api/v1/batches/{batch}/files/{item['key']}", stream, item["size"])


if __name__ == "__main__":
    intake = LocalIntake(getpass.getpass("로컬 소유자 암호: "))
    with sqlite3.connect("/checkpoint/watch.sqlite") as db:
        while True:
            scan("/inbox", db, intake)
            time.sleep(5)
