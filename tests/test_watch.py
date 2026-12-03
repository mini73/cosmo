import hashlib
import sqlite3
import tempfile
import unittest
from pathlib import Path

from app.watch import scan


class WatchTest(unittest.TestCase):
    def test_stability_links_retry_and_restart(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp, "in")
            folder.mkdir()
            source = folder / "note.txt"
            source.write_bytes(b"draft")
            (folder / "alias").symlink_to(source)
            (folder / "outside").symlink_to(Path(tmp))
            (folder / "draft.part").write_bytes(b"unfinished")
            checkpoint = Path(tmp, "state")
            seen = []
            def receive(item, stream):
                seen.append((item["path"], stream.read(), item["key"]))
                if len(seen) == 1:
                    raise ConnectionError()
            with sqlite3.connect(checkpoint) as db:
                scan(folder, db, receive)
                source.write_bytes(b"finished")
                scan(folder, db, receive)
                self.assertEqual(seen, [])
                scan(folder, db, receive)
                self.assertEqual(seen, [])
                (folder / "note.txt.ready").write_text(hashlib.sha256(b"finished").hexdigest())
                with self.assertRaises(ConnectionError):
                    scan(folder, db, receive)
            with sqlite3.connect(checkpoint) as db:
                scan(folder, db, receive)
                scan(folder, db, receive)
            self.assertEqual(len(seen), 2)
            self.assertEqual(seen[0], seen[1])
            self.assertEqual(seen[0][:2], ("note.txt", b"finished"))
            self.assertEqual(source.read_bytes(), b"finished")

    def test_bulk_checkpoint(self):
        with tempfile.TemporaryDirectory() as tmp, sqlite3.connect(":memory:") as db:
            root = Path(tmp)
            for i in range(210):
                f = root / str(i)
                data = f.name.encode()
                f.write_bytes(data)
                Path(str(f)+".ready").write_text(hashlib.sha256(data).hexdigest())
            received=[]
            def accept(item, stream):
                self.assertEqual(item["name"].encode(), stream.read())
                received.append(item["key"])
            for _ in range(3):
                scan(root, db, accept)
            self.assertEqual(len(set(received)),210)
            self.assertEqual(len(received),210)
