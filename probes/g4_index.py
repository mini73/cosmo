"""Only use with an isolated restored or synthetic Compose project."""
from app.db import connect
from app.recovery import index_missing
with connect() as db:
    row=db.execute("""SELECT p.source FROM search_passage p JOIN original_version v ON v.id=p.source WHERE v.name='U001 lecture.pdf'
        AND p.kind='body' AND p.body LIKE '%WPA2%' LIMIT 1""").fetchone()
    assert row
    v=row[0]
    def contents(db):return db.execute("SELECT generation,kind,block,body,anchor FROM search_passage WHERE source=%s ORDER BY kind,block",(v,)).fetchall()
    expected=contents(db)
    db.execute("DELETE FROM search_passage WHERE source=%s",(v,))
    db.execute("INSERT INTO rebuild_queue VALUES(%s,false) ON CONFLICT DO NOTHING",(v,))
index_missing()
with connect() as db:assert contents(db)==expected
print("lost U001 index rebuilt from stored generation, including exact text and PDF block positions")
