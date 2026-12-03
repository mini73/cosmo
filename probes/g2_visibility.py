from uuid import uuid4
from contextlib import contextmanager
from flask import Flask
from app.search_api import search
from app.db import connect
from unittest.mock import patch

with connect() as db:
    @contextmanager
    def same(): yield db
    doc,old,new=uuid4(),uuid4(),uuid4()
    word="visibility"+doc.hex
    db.execute("INSERT INTO document VALUES(%s)",(doc,))
    for v,offset in ((old,1),(new,0)):
        db.execute("""INSERT INTO original_version(id,document_id,name,sha,size,created)
            VALUES(%s,%s,%s,'synthetic',0,now()-%s*interval '1 day')""",(v,doc,word,offset))
    with Flask(__name__).app_context(),patch("app.search_api.encode",side_effect=ConnectionError()):
        result=search(same,{"q":word})
        assert len(result["results"])==1 and result["results"][0]["source"]==str(new)
        assert result["semantic_limit"]
        assert not search(same,{"q":word,"scope":str(old)})["results"]
        assert search(same,{"q":word,"scope":str(old),"history":"1"})["results"][0]["source"]==str(old)
        db.execute("UPDATE original_version SET trashed_at=now() WHERE id=%s",(new,))
        assert not search(same,{"q":word})["results"]
    db.rollback()
print("current document only, explicit historical scope, trash exclusion and lexical fallback passed")
