import re
from datetime import date,time

DOMAINS=("공부","과제","업무","개인")
DATE_PATTERN=re.compile(r"(?<!\d)(?:(\d{4})\s*(?:년|[-./])\s*)?(\d{1,2})\s*(?:월|[-./])\s*(\d{1,2})(?:일)?(?!\d)")

EXAM_LINE = re.compile(
    r"(?P<label>시험|중간고사|기말고사)(?:\s*[:：]\s*|\s+)" + DATE_PATTERN.pattern
    + r"(?:\s*\([월화수목금토일](?:요일)?\))?"
    + r"(?:\s+(?P<start>(?:[01]\d|2[0-3]):[0-5]\d)\s*[-–~]\s*(?P<end>(?:[01]\d|2[0-3]):[0-5]\d))?"
)

def exam_schedule(quote, block, number):
    # HTML extraction can join the next labelled field to the end of the time.
    heading = re.split(r"(?:시험\s*)?범위\s*[:：]?\s*", quote, maxsplit=1)[0].strip()
    match = EXAM_LINE.fullmatch(heading)
    if not match or len(quote) > 700 or re.search(r"취소|연기|미정|예시|예제", quote):
        return None
    stamp = DATE_PATTERN.search(heading)
    year, month, day = stamp.groups()
    try:
        value = date(int(year or 2000), int(month), int(day))
    except ValueError:
        return None
    start, end = match.group("start", "end")
    if start and end <= start:
        return None
    source_date = value.isoformat() if year else None
    return dict(domain="공부", kind="event" if start else "task", title=heading, checks=[],
                start=start, end=end, source_date=source_date,
                evidence=[dict(block=number, anchor=block.get("anchor", {}), quote=quote)],
                dates=[dict(raw=stamp.group(), block=number, month=value.month, day=value.day,
                            date=source_date, quote=quote)], reason="원문의 시험 일정에서 확인했습니다.")

def suggestion(blocks):
    evidence=[];checks=[];dates=[]
    for n,b in enumerate(blocks,1):
        text=b.get("text","").strip()
        if re.search(r"과제|실습 안내|제출 조건|assignment",text,re.I):
            evidence.append(dict(block=n,anchor=b.get("anchor",{}),quote=text[:700]))
        for line in text.splitlines():
            if not re.search(r"제출|마감|기한|deadline",line,re.I) or re.search(r"미기재|미정|마감 없음",line):continue
            for m in DATE_PATTERN.finditer(line):
                y,month,day=m.groups()
                try: value=date(int(y or 2000),int(month),int(day))
                except ValueError:continue
                dates.append(dict(raw=m.group(),date=value.isoformat() if y else None,month=value.month,day=value.day,block=n))
        for line in text.splitlines():
            m=re.match(r"^\s*(?:[-*•]|\d+[.)])\s+(\S.*)$",line)
            if m and len(checks)<50:checks.append({"text":m[1][:250],"done":False,"block":n})
    if not evidence:
        for n, block in enumerate(blocks, 1):
            for line in block.get("text","").splitlines():
                match = re.match(r"^\s*(강의 핵심|복습 주제|회의 후속|회의 결정|생활 계획|여가 목표)\s*[:：]\s*(\S.*)", line)
                if not match:
                    continue
                label, topic = match.groups()
                domain = {"강의 핵심":"공부","복습 주제":"공부","회의 후속":"업무","회의 결정":"업무",
                          "생활 계획":"개인","여가 목표":"개인"}[label]
                reason = f"허용된 원문의 ‘{label}’ 항목에서 찾았습니다."
                if domain == "공부":
                    reason += " 이해 확인 질문 · 이 내용을 원문 근거로 어떻게 설명하시겠습니까?"
                applicable = [entry for entry in dates if entry["block"] == n] if domain == "업무" else []
                deadline = applicable[0]["date"] if len({d["date"] for d in applicable})==1 else None
                owner = re.search(r"담당(?:자)?\s*[:：]\s*([^,;·\n]{1,60}?)(?=\s+(?:기한|마감)|[,;·]|$)", line)
                if domain == "업무" and owner:
                    reason += " 원문 담당 표기 · " + owner[1].strip()
                return dict(domain=domain,title=topic[:150],evidence=[dict(block=n,anchor=block.get("anchor",{}),
                            quote=line.strip()[:700])], checks=[], dates=applicable, source_date=deadline, reason=reason)
        for n, block in enumerate(blocks, 1):
            for line in block.get("text", "").splitlines():
                quote = line.strip()
                schedule = exam_schedule(quote, block, n)
                if schedule:
                    return schedule
                heading = quote.partition("·")[0].rstrip()
                match = DATE_PATTERN.match(heading)
                if not match or not re.fullmatch(r"\s+(?:(?:중간|기말)\s*)?시험\s+대비", heading[match.end():]):
                    continue
                if re.search(r"취소|연기|미정|예시|예제", quote) or len(quote) > 700:
                    continue
                year, month, day = match.groups()
                try:
                    value = date(int(year or 2000), int(month), int(day))
                except ValueError:
                    continue
                source_date = value.isoformat() if year else None
                return dict(domain="공부", kind="task", title=heading, checks=[], source_date=source_date,
                            evidence=[dict(block=n, anchor=block.get("anchor", {}), quote=quote)],
                            dates=[dict(raw=match.group(), block=n, month=value.month, day=value.day,
                                        date=source_date, quote=quote)],
                            reason="원문의 시험 대비 표제에서 날짜를 확인했습니다.")
        return None
    distinct=set(d["date"] for d in dates)
    return dict(title=evidence[0]["quote"].splitlines()[0][:150],evidence=evidence[:12],checks=checks,
                dates=dates[:20],source_date=dates[0]["date"] if len(distinct)==1 else None,
                reason="안내문 본문에서 과제 또는 제출 조건을 확인했습니다.")

def reference_entries(facts):
    if facts.get("schedule_type"):
        return facts["evidence"]
    return facts.get("dates") or facts.get("evidence", [])


def review_references(facts, lookup):
    """Resolve stored locators only against blocks from the recorded extraction."""
    dates = facts.get("dates") or []
    references = []
    for entry in reference_entries(facts):
        number = entry.get("block")
        block = lookup(number) if type(number) is int and number > 0 else None
        quote = entry.get("quote", "")
        text = (block or {}).get("text", "")
        if dates and not quote:
            lines = {line.strip() for line in text.splitlines()
                     if re.search(r"제출|마감|기한|deadline", line, re.I)
                     and any(m.group() == entry.get("raw") for m in DATE_PATTERN.finditer(line))}
            quote = next(iter(lines)) if len(lines) == 1 else ""
        ref = None
        if quote and quote in text:
            ref = dict(block=number, page=block.get("anchor", {}).get("page"), quote=quote)
        if ref not in references:
            references.append(ref)
    return references or [None]

def needs_confirmed_date(facts):
    return any(entry.get("month") and entry.get("day") and not entry.get("date")
               for entry in facts.get("dates") or [])


def validated_item(data, *, pending_year=False):
    if not isinstance(data,dict):raise ValueError("항목 입력이 필요합니다.")
    title=data.get("title");kind=data.get("kind");domain=data.get("domain","개인")
    if not isinstance(title,str) or not 1<=len(title.strip())<=200:raise ValueError("제목을 1~200자로 입력해 주세요.")
    if kind not in ("task","deadline","event") or domain not in DOMAINS:raise ValueError("유형과 분야를 확인해 주세요.")
    day=data.get("date") or None;start=data.get("start") or None;end=data.get("end") or None
    try:
        if day:day=date.fromisoformat(day).isoformat()
        if start:time.fromisoformat(start)
        if end:time.fromisoformat(end)
    except (TypeError,ValueError):raise ValueError("날짜·시간 형식을 확인해 주세요.") from None
    if kind=="event" and not ((day or pending_year) and start and end):raise ValueError("일정은 날짜·시작·종료 시각이 필요합니다.")
    if bool(start)!=bool(end) or (start and (not (day or pending_year) or not re.fullmatch(r"\d\d:\d\d",start) or not re.fullmatch(r"\d\d:\d\d",end) or end<=start)):
        raise ValueError("종료는 시작보다 늦어야 합니다.")
    if kind=="deadline" and not day and not pending_year:kind="task"
    checks=data.get("checks",[])
    if not isinstance(checks,list) or len(checks)>100:raise ValueError("체크리스트를 확인해 주세요.")
    clean=[]
    for c in checks:
        if not isinstance(c,dict) or not isinstance(c.get("text"),str) or not 0<len(c["text"].strip())<=250 or type(c.get("done",False)) is not bool:raise ValueError("체크 항목을 확인해 주세요.")
        clean.append(dict(text=c["text"].strip(),done=c.get("done",False)))
    if type(data.get("done",False)) is not bool:raise ValueError("완료 상태를 확인해 주세요.")
    return dict(title=title.strip(),kind=kind,domain=domain,date=day,start=start,end=end,checks=clean,done=data.get("done",False))


def meeting_references(facts, own_version, sources):
    if facts.get("domain") != "업무":
        return []
    names = set()
    for evidence in facts["evidence"]:
        for match in re.finditer(r"관련 문서\s*[:：]\s*([^,;·\n]+)", evidence["quote"]):
            names.add(match[1].strip())
    return [dict(version=s["version"],title=s["title"]) for s in sources
            if s["allowed"] and s["version"]!=own_version and s["title"] in names]
