"""Read models for the home cards and the protected navigation."""
from collections import Counter
from datetime import timedelta
from functools import cache
from zoneinfo import ZoneInfo

import psycopg
from flask import jsonify

from .map_api import catalog, relation_signature, stored_edges
from .planner import attach_references

PENDING = """FROM proposal p JOIN planner_source s ON s.version=p.version AND s.allowed
    JOIN visible_version v ON v.id=p.version WHERE p.state='discovered'"""


def pending_card(db):
    rows=db.execute("SELECT p.draft->>'title',p.draft->>'domain' "+PENDING+" ORDER BY p.created DESC,p.id")
    titles=[]
    domains=Counter()
    for title,domain in rows:
        titles.append(title)
        domains[domain]+=1
    return dict(titles=titles,domains=domains,total=len(titles))


def korean_day(instant):
    return instant.astimezone(ZoneInfo("Asia/Seoul")).date()


def collection_counts(db,day):
    monday=day-timedelta(days=day.weekday())
    rows=db.execute("""WITH versions AS (
        SELECT DISTINCT ON(document_id) id,min(created) OVER(PARTITION BY document_id) first_seen
        FROM original_version ORDER BY document_id,created DESC,id DESC
    ), active AS (
        SELECT first_seen FROM versions JOIN visible_version USING(id)
        UNION ALL SELECT created FROM collected_link WHERE trashed_at IS NULL
    ), days AS (
        SELECT (first_seen AT TIME ZONE 'Asia/Seoul')::date - %s::date AS weekday FROM active
    ) SELECT CASE WHEN weekday BETWEEN 0 AND 6 THEN weekday END, count(*) FROM days GROUP BY 1""",(monday,)).fetchall()
    by_day=[0]*7
    for weekday,count in rows:
        if weekday is not None:
            by_day[weekday]=count
    return dict(total=sum(count for _,count in rows),added=sum(by_day),by_day=by_day)


def classification(docs):
    counts=Counter()
    for doc in docs:
        counts.update({path[0] for path in doc["paths"] if path})
    named={k:v for k,v in counts.items() if k!="미분류"}
    peak=max(named.values(),default=0)
    return dict(groups=dict(sorted(counts.items())),top=sorted(k for k,v in named.items() if v==peak))


def relation_count(db,docs):
    paused=db.execute("SELECT paused FROM assistant_settings WHERE id=1").fetchone()[0]
    if any(d["status"] in ("queued","running") for d in docs):
        return None
    if not paused and sum(not d["link"] for d in docs)>1:
        marker=db.execute("SELECT signature FROM map_relation_snapshot WHERE id=1").fetchone()
        if not marker or marker[0]!=relation_signature(db,docs):
            return None
    edges=stored_edges(db,{d["id"]:d for d in docs},paused)
    keys=set()
    for edge in edges:
        if edge["kind"] not in ("reference","similar"):
            continue
        ends=(edge["source"],edge["target"])
        if edge["kind"]=="similar": ends=tuple(sorted(ends))
        keys.add((edge["kind"],*ends))
    return len(keys)


def items(db,kind,day):
    where={"deadline":"fields->>'kind'='deadline' AND fields->>'date'>=%s",
           "today":"fields->>'date'=%s","undated":"fields->>'kind'='task' AND fields->>'date' IS NULL"}[kind]
    rows=db.execute("""SELECT id,proposal,fields FROM planner_item WHERE NOT removed
        AND fields->>'done'='false' AND """+where+"""
        ORDER BY fields->>'date',fields->>'start' NULLS LAST,id"""+(" LIMIT 1" if kind=="deadline" else ""),
        () if kind=="undated" else (day.isoformat(),)).fetchall()
    proposals={p for _,p,_ in rows if p and kind!="today"}
    sources={}
    if proposals:
        for pid,v,g,f,title in db.execute("""SELECT p.id,p.version,p.generation,p.facts,coalesce(nullif(a.fields->>'title',''),v.name)
            FROM proposal p JOIN visible_version v ON v.id=p.version JOIN planner_source s ON s.version=v.id AND s.allowed
            LEFT JOIN annotations a ON a.version=v.id WHERE p.id=ANY(%s::uuid[])""",(list(proposals),)):
            sources[pid]=dict(version=str(v),generation=g,facts=f,title=title)
        attach_references(db,sources.values())
    result=[]
    for item_id,pid,fields in rows:
        item={key:fields.get(key) for key in ("title","date","kind","start","end")}
        item["id"]=str(item_id)
        if kind!="today":
            item["from_proposal"]=pid is not None
            source=sources.get(pid)
            item["references"]=[dict(version=source["version"],generation=source["generation"],title=source["title"],
                                     block=r["block"],page=r["page"]) for r in source["references"] if r] if source else []
        result.append(item)
    return result


def register_home(app,check_session,database,today=None):
    @app.get("/api/v1/home/overview")
    def home_overview():
        check_session()
        with database() as db:
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            day=today() if today else korean_day(db.execute("SELECT now()").fetchone()[0])
            @cache
            def documents():
                return catalog(db)
            readers={"collection":lambda:collection_counts(db,day),"relations":lambda:relation_count(db,documents()),
                     "space":lambda:classification(documents()),"pending":lambda:pending_card(db)}
            for name in ("deadline","today","undated"):
                readers[name]=lambda name=name:items(db,name,day)
            cards={}
            errors=[]
            for name,read in readers.items():
                try:
                    with db.transaction():
                        cards[name]=read()
                except psycopg.Error:
                    errors.append(name)
        return jsonify(day=day.isoformat(),cards=cards,errors=errors)

    @app.get("/api/v1/navigation")
    def navigation():
        check_session()
        with database() as db:
            paused,wait,count=db.execute("SELECT paused,wait_reason,(SELECT count(*) "+PENDING+
                ") FROM assistant_settings WHERE id=1").fetchone()
        return jsonify(pending=count,lens="paused" if paused else "waiting" if wait else "blocked")
