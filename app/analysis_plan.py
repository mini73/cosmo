"""Local rules for bounded model requests and their verifiable outputs."""
import re
from collections import defaultdict
from .schedule_context import contextual_schedules, LABEL, SKIP
from .calendar_table import calendar_periods, grid_position, merged_spans

SUMMARY = {
    "과제": "요구한 작업과 구현 의무, 제출물, 검증 조건을 구분하고 완료 여부를 추정하지 마세요.",
    "공지": "대상, 일정의 시작과 종료, 신청·제출 마감을 각각 근거와 연결하세요.",
    "강의": "핵심 개념, 적용 조건과 예외를 구분하세요.",
}
GENERAL = "원문의 핵심 사실과 조건, 누락된 범위를 구분하세요."


def summary_focus(kind):
    names = {"과제 안내":"과제", "과제 안내문":"과제", "일정":"공지", "공지사항":"공지",
             "강의자료":"강의", "강의 자료":"강의"}
    return SUMMARY.get(names.get(kind, kind), GENERAL)


def call_limit(blocks, purpose):
    chunks = (blocks + 31) // 32
    total = chunks
    while purpose == "summary" and chunks > 1:
        chunks = (chunks + 7) // 8
        total += chunks
    return total


HEADER = re.compile(r"(?:시험일(?:시)?|신청|등록|접수|제출|작성|신청 기간|접수 기간|기간|시작|종료|마감|날짜|월|일|일정|업무|항목|대상|수량|금액|단위|구분|내용|비고)")


def table_positions(blocks):
    """Link explicit column labels, without inheriting across tables or page breaks."""
    sheets = merged_spans(blocks)
    groups = defaultdict(list)
    for n, block in enumerate(blocks, 1):
        a = grid_position(block).get("anchor", {})
        if all(type(a.get(k)) is int and a[k]>0 for k in ("row","column")):
            scope = tuple(a.get(k) for k in ("page","sheet","section","slide","object","table"))
            groups[scope].append((a["row"],a["column"],n,block))
    result = {}
    for table, entries in enumerate(groups.values(), 1):
        headers = {}
        previous_row = None
        for row,col,n,b in sorted(entries,key=lambda entry: entry[:3]):
            if previous_row is not None and row > previous_row + 1:
                headers.clear()
            previous_row = row
            a = b["anchor"]
            span, height = sheets.get((a.get("sheet"),a.get("cell")), (b.get("column_span",1),b.get("row_span",1)))
            span = span if type(span) is int and 1 <= span <= 256 else 1
            parents = [index for header_row,index in headers.get(col,[]) if header_row < row]
            result[n] = dict(table=table,row=row,column=col,headers=parents)
            if span>1: result[n]["column_span"]=span
            if type(height) is int and height>1: result[n]["row_span"]=height
            if b.get("header") or HEADER.fullmatch(b["text"].strip()):
                for target in range(col,col+span):
                    # A new main heading replaces the previous group. A subheading
                    # belongs only to immediately preceding header rows.
                    prior = headers.get(target,[])
                    headers[target] = (prior[-2:] if prior and prior[-1][0]==row-1 else []) + [(row,n)]
        # A row/column locator identifies a value even if it has no known header.
    return result


def verified_schedules(sources, citations, candidates):
    """Accept only fields that independently match a cited event and its own date."""
    if not isinstance(candidates,list) or len(candidates)>32:
        return []
    if not sources or len({(s["version"],s["generation"]) for s in sources})!=1: return []
    evidence = {s["block"]:s for s in sources}
    quotes=defaultdict(list)
    for entry in citations:
        s=evidence.get(entry["block"])
        if s and s["version"]==entry["version"] and s["generation"]==entry["generation"] and entry["quote"] in s["text"]:
            quotes[s["block"]].append(entry["quote"])
    facts=[]
    # Retain extraction block numbers and gaps so two selected, distant rows never become neighbors.
    blocks=[{"text":"","anchor":{}} for _ in range(max(evidence))]
    for n,source in evidence.items():
        blocks[n-1]=source
    facts.extend(contextual_schedules(blocks))
    facts.extend(calendar_periods(blocks))
    # For a date-first agenda entry the model selects the event, while the original
    # whole line independently proves its type, date and times.
    for n,source in evidence.items():
        line=source["text"].strip()
        if len(line)>300 or SKIP.search(line): continue
        reverse=re.fullmatch(r"(?P<value>[0-9][0-9년월일시분:~～–—. /부터까지-]+)\s*[·|]\s*(?P<label>.+)",line)
        if not reverse or not LABEL.fullmatch(reverse["label"]): continue
        reordered=reverse["label"]+" "+reverse["value"]
        for f in contextual_schedules([dict(source,text=reordered)]):
            f["evidence"]=[dict(block=n,anchor=source["anchor"],quote=line)]
            f["dates"][0].update(block=n,quote=line)
            facts.append(f)
    verified = []
    for c in candidates:
        if not isinstance(c,dict) or type(c.get("block")) is not int: continue
        n=c["block"]
        if n not in evidence or any(type(c.get(k)) is not int for k in ("month","day")): continue
        for f in facts:
            if n not in {e["block"] for e in f["evidence"]}: continue
            stamp = f["dates"][0]
            year = int(stamp["date"][:4]) if stamp["date"] else None
            expected = dict(kind=f["schedule_type"],month=stamp["month"],day=stamp["day"],year=year,
                            start=f["start"] or f["point_time"],end=f["end"],block=n)
            if c != expected or not all(any(e["quote"] in q for q in quotes[e["block"]]) for e in f["evidence"]):
                continue
            if f not in verified:
                verified.append(f)
    return verified


def normalize_answer(task, sources, part):
    """Present structured summaries and schedules through the existing text-answer contract."""
    from .retrieval import validate_citations
    value = part.get("text")
    if task == "summary" and isinstance(value, dict) and 0 < len(value) <= 32:
        lines = []
        for heading, body in value.items():
            if isinstance(body, list) and body and all(isinstance(entry, str) for entry in body):
                body = ", ".join(body)
            if not isinstance(heading, str) or not isinstance(body, str) or not body.strip():
                return part
            lines.append(f"{heading}: {body}")
        return dict(part, text="\n".join(lines))
    if task == "schedule" and isinstance(value, list):
        citations = part.get("citations")
        if not isinstance(citations, list) or not validate_citations(sources, citations):
            return part
        if part.get("schedules", value) != value:
            return part
        facts = verified_schedules(sources, citations, value)
        if part.get("status") == "supported" and facts and len(facts) == len(value):
            return dict(part, text="\n".join(f["title"] for f in facts), schedules=value)
        return dict(part, status="conflict" if part.get("status")=="conflict" else "partial",
                    text="일정 근거를 추가로 확인해 주세요.", schedules=[])
    return part
