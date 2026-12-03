import hashlib
import io
import tempfile
import unittest
from pathlib import Path
from app.originals import Originals
from app.intake import ManifestError


class OriginalsTests(unittest.TestCase):
    def test_download_bytes_and_reuse(self):
        with tempfile.TemporaryDirectory() as d:
            store = Originals(Path(d))
            raw = b"synthetic original"
            sha = hashlib.sha256(raw).hexdigest()
            for _ in range(2):
                store.publish(io.BytesIO(raw),len(raw),sha)
            self.assertEqual(store.path(sha).read_bytes(),raw)
            self.assertEqual(len(list(Path(d).rglob(sha))),1)

    def test_failed_stream_never_published(self):
        class Broken:
            def read(self,n): raise OSError("interrupted")
        with tempfile.TemporaryDirectory() as d:
            store = Originals(Path(d))
            for stream in (io.BytesIO(b"wrong"), io.BytesIO(b""), Broken()):
                with self.assertRaises((ManifestError,OSError)):
                    store.publish(stream,3,"0"*64)
            self.assertFalse(any(p.is_file() for p in Path(d).rglob("*")))

    def test_reconcile_missing_orphan_and_corrupt(self):
        with tempfile.TemporaryDirectory() as d:
            store = Originals(Path(d))
            sha = hashlib.sha256(b"ok").hexdigest()
            self.assertEqual(store.inspect(sha, True),"missing")
            store.publish(io.BytesIO(b"ok"),2,sha)
            self.assertEqual(store.inspect(sha, False),"orphan")
            self.assertEqual(store.inspect(sha, True),"ready")
            store.path(sha).write_bytes(b"broken")
            self.assertEqual(store.inspect(sha, True),"quarantined")
            self.assertFalse(store.path(sha).exists())
            self.assertEqual(next((Path(d)/"quarantine").iterdir()).read_bytes(),b"broken")
