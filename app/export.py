import hashlib
import json
import tempfile
from zipfile import ZipFile,ZIP_DEFLATED
from flask import send_file

def register_export(app,authorize,database,originals):
    @app.get("/api/v1/export")
    def owner_export():
        authorize()
        stream=tempfile.TemporaryFile()
        try:
            with database() as guard,database() as db,ZipFile(stream,"w",ZIP_DEFLATED) as out:
                guard.execute("SELECT pg_advisory_xact_lock(901101,1)")
                db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
                docs=[];seen=set();notes=["# 결 자료 내보내기",""]
                for v,d,name,sha,fields in db.execute("""SELECT v.id,v.document_id,v.name,v.sha,coalesce(a.fields,'{}') FROM visible_version v
                    LEFT JOIN annotations a ON a.version=v.id ORDER BY v.created,v.id"""):
                    if sha not in seen:
                        path=originals.path(sha)
                        with path.open("rb") as source:
                            if hashlib.file_digest(source,"sha256").hexdigest()!=sha:raise ValueError("원본 해시 불일치")
                        out.write(path,"originals/"+sha);seen.add(sha)
                    docs.append(dict(version=str(v),document=str(d),name=name,sha256=sha,fields=fields))
                    notes.extend(["## "+name,"","원본 SHA-256 · "+sha,fields.get("note",""),"분류 · "+", ".join(fields.get("classification",[])),""])
                links=[dict(id=str(i),url=url,notes=body) for i,url,body in db.execute("""SELECT l.id,l.url,ARRAY(SELECT body FROM link_note
                    WHERE link=l.id ORDER BY id) FROM collected_link l WHERE trashed_at IS NULL ORDER BY l.id""")]
                relations=[dict(source=str(s),target=str(t),kind=k,evidence=why) for s,t,k,why in db.execute("""SELECT e.source_version,e.target_version,e.kind,e.reason FROM map_edge e
                    JOIN visible_version s ON s.id=e.source_version JOIN visible_version t ON t.id=e.target_version""")]
                notes.extend("출처 · "+l["url"]+"\n"+"\n".join(l["notes"]) for l in links)
                notes.extend(r["kind"]+" · "+r["source"]+" → "+r["target"]+" · "+r["evidence"] for r in relations)
                out.writestr("자료.json",json.dumps(dict(documents=docs,links=links,relations=relations),ensure_ascii=False,indent=2))
                out.writestr("자료.md","\n".join(notes))
            stream.seek(0)
            return send_file(stream,mimetype="application/zip",as_attachment=True,download_name="결-자료.zip")
        except BaseException:
            stream.close();raise
