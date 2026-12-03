"""Local schedule interpretation. References always point into the original extraction."""
import re
from datetime import date

from .calendar_table import calendar_periods, grid_position
from .planner_rules import DATE_PATTERN, suggestion

LABEL = re.compile(r"중간고사|기말고사|시험(?:일시|일자|일|\s*응시)?|(?:사전|본)?등록(?:\s*(?:기간|기한|마감))?|신청(?:\s*(?:작성\s*)?기간|\s*마감)|접수(?:\s*기간|\s*마감)|(?:작성\s*/\s*)?제출\s*(?:기간|기한|마감)|작성\s*기간")
SKIP = re.compile(r"예시|예제|시험\s*후기|미정|연기|취소|지난해|작년")
CLOCK = re.compile(r"(?<!\d)([01]?\d|2[0-3])\s*:\s*([0-5]\d)(?!\d)")
RANGE = re.compile(r"\s*(?:[~～–—-]|부터)\s*")
WEEKDAY = re.compile(r"\(\s*[월화수목금토일](?:요일)?\s*\)")
SCOPE = ("section","sheet","slide","object","page","image","table")


def neighbors(first, second):
    a, b = first.get("anchor",{}), second.get("anchor",{})
    if any(a.get(k) != b.get(k) for k in SCOPE):
        return False
    if "row" in a or "row" in b:
        return a.get("row") == b.get("row") and a.get("column",0) <= b.get("column",0)
    if "bbox" in a and "bbox" in b and ("page" in a or "image" in a):
        x,y,w,h = a["bbox"]
        nx,ny,_,nh = b["bbox"]
        overlap = min(y+h,ny+nh)-max(y,ny)
        return overlap >= min(h,nh)*0.5 and nx >= x and nx-x-w <= 3*max(h,nh)
    return False


def next_field(a, b):
    if "row" in a or "row" in b or any(a.get(k) != b.get(k) for k in SCOPE):
        return False
    if "bbox" in a and "bbox" in b:
        x, y, _, h = a["bbox"]
        nx, ny, _, nh = b["bbox"]
        return abs(x-nx) <= max(h,nh) and 0 < ny-y <= 2*max(h,nh)
    for key in ("line","paragraph"):
        if type(a.get(key)) is int:
            return b.get(key) == a[key]+1
    return False


def contexts(blocks):
    groups=[]
    for index, block in enumerate(blocks,1):
        block = grid_position(block)
        text=block.get("text","").strip()
        if not text and "row" in block.get("anchor", {}):
            continue
        if not text or len(text)>2000 or "\t" in text:
            groups.append([])
            continue
        if not groups or not groups[-1] or not neighbors(groups[-1][-1][1],block):
            groups.append([])
        groups[-1].append((index,block))
    headers = {}
    table_position = None
    for i, group in enumerate(groups):
        if not group:
            headers.clear()
            table_position = None
            continue
        anchor = group[0][1].get("anchor", {})
        if "row" in anchor:
            table = tuple(anchor.get(k) for k in SCOPE)
            position = (table, anchor["row"])
            if table_position != (table, anchor["row"] - 1):
                headers.clear()
            table_position = position
            fields = {b["anchor"].get("column"): (n,b) for n,b in group
                      if LABEL.fullmatch(b["text"].strip(" :："))}
            if fields and not any(DATE_PATTERN.search(b["text"]) for _,b in group):
                headers = fields
                continue
            if headers and not fields:
                for n,b in group:
                    field = headers.get(b["anchor"].get("column"))
                    if field and DATE_PATTERN.match(b["text"].strip()):
                        yield [field,(n,b)]
                continue
        else:
            headers.clear()
            table_position = None
        following = groups[i+1] if i+1<len(groups) else []
        # A wrapped list entry can start after an arrow on the preceding line.
        cuts = [j for j,(_,b) in enumerate(group) if b["text"].strip() in (">","→","⇒")]
        start = 0
        for cut in cuts:
            if start < cut:
                yield group[start:cut]
            start = cut+1
        section = group[start:]
        if not section:
            continue
        text = " ".join(b["text"].strip() for _,b in section)
        field = LABEL.search(text)
        if following and field and not text[field.end():].strip(" :：") and not DATE_PATTERN.search(text):
            first = following[0][1]
            a, b = anchor, first.get("anchor",{})
            if next_field(a,b) and DATE_PATTERN.match(first["text"].lstrip(" (")):
                combined = section + following
                third = groups[i+2] if i+2<len(groups) else []
                date_text = " ".join(part["text"] for _,part in following).strip()
                if third and DATE_PATTERN.fullmatch(WEEKDAY.sub("",date_text).strip()):
                    time_text = " ".join(part["text"] for _,part in third)
                    if next_field(b,third[0][1].get("anchor",{})) and re.fullmatch(r"@\s*[-~–～]\s*@",CLOCK.sub("@",time_text).strip()):
                        combined += third
                yield combined
                continue
        group = section
        # Preserve physical line boundaries inside a single large text block.
        if len(group)==1:
            index,block=group[0]
            for line in block["text"].splitlines():
                if line.strip():
                    sentences = re.split(r"(?<=다\.)\s+", line.strip())
                    if (len(sentences) > 1 and not SKIP.search(line)
                            and all(LABEL.search(s) and DATE_PATTERN.search(s) for s in sentences)):
                        for sentence in sentences:
                            yield [(index, dict(block, text=sentence))]
                    else:
                        yield [(index,dict(block,text=line.strip()))]
        else:
            yield group


def contextual_schedules(blocks):
    for group in contexts(blocks):
        line=" ".join(b["text"].strip() for _,b in group)
        if len(line)>700 or SKIP.search(line):
            continue
        label=LABEL.search(line)
        if not label or LABEL.search(line,label.end()):
            continue
        subject=line[:label.end()].strip()
        # A following metadata field cannot supply an event date or clock.
        value=re.split(r"[·|]|(?:시험\s*)?범위|방식",line[label.end():],maxsplit=1)[0]
        value=WEEKDAY.sub(" ",value).strip(" .:：()")
        value = re.sub(r"^[은는]\s+", "", value)
        value = re.sub(r"(?:이다|입니다|\s+진행(?:한다|합니다|된다|됩니다))$", "", value).rstrip()
        until = value.startswith(("~","～"))
        if until:
            value=value[1:].lstrip()
        stamps=list(DATE_PATTERN.finditer(value))
        if not stamps or len(stamps)>2 or len(subject)>100:
            continue
        if stamps[0].start() and not re.fullmatch(r"[가-힣\s]{1,24}",value[:stamps[0].start()]):
            continue
        # Only an exam header may have descriptive words between label and date.
        exam=label.group().startswith(("시험","중간고사","기말고사"))
        if value[:stamps[0].start()].strip() and (not exam or len(group)==1):
            continue
        parts=[]
        for j,stamp in enumerate(stamps):
            year,month,day=stamp.groups()
            try:
                valid=date(int(year or 2000),int(month),int(day))
            except ValueError:
                break
            tail=value[stamp.end():stamps[j+1].start() if j+1<len(stamps) else None].strip().lstrip(".").strip()
            clocks=[f"{int(m[1]):02}:{m[2]}" for m in CLOCK.finditer(tail)]
            pattern=CLOCK.sub("@",tail).strip()
            if j+1<len(stamps):
                if not RANGE.fullmatch(pattern.removeprefix("@")):
                    break
            elif not re.fullmatch(r"(?:@(?:\s*(?:[~～–—-]|부터)\s*@)?)?\s*(?:까지)?",pattern):
                break
            if len(clocks)>2 or (len(stamps)==2 and len(clocks)>1) or (len(clocks)==2 and clocks[1]<=clocks[0]):
                break
            parts.append((stamp.group(),valid,valid.isoformat() if year else None,clocks))
        if len(parts)!=len(stamps) or (exam and len(parts)>1):
            continue
        if len(parts)==2 and parts[0][2] and parts[1][2] and parts[1][1]<parts[0][1]:
            continue
        evidence=[dict(block=n,anchor=b.get("anchor",{}),quote=b["text"].strip()) for n,b in group]
        for j,(raw,valid,iso,clocks) in enumerate(parts):
            category="시험일" if exam else ("제출" if "제출" in label.group() else "작성" if label.group().startswith("작성") else "신청")
            if not exam:
                category+=(" 시작" if j==0 else " 마감") if len(parts)==2 else (" 마감" if until or re.search("마감|기한",label.group()) else "일")
            point=clocks[0] if len(clocks)==1 else None
            title=f"{subject} · {category} {raw}"+(" "+"–".join(clocks) if clocks else "")
            yield dict(domain="공부",kind="event" if len(clocks)==2 else "deadline" if iso and "마감" in category else "task",
                       schedule_type=category,title=title,checks=[],source_date=iso,point_time=point,
                       start=clocks[0] if len(clocks)==2 else None,end=clocks[1] if len(clocks)==2 else None,
                       dates=[dict(raw=raw,month=valid.month,day=valid.day,date=iso,block=evidence[0]["block"],
                                   quote=evidence[0]["quote"])], evidence=evidence,
                       reason=f"같은 원문 문맥에서 {category}의 근거를 확인했습니다.")


def schedule_proposals(blocks):
    original = suggestion(blocks)
    candidates = [*contextual_schedules(blocks), *calendar_periods(blocks)]
    # A document-level homework fallback can mistake both endpoints for deadlines.
    # Keep its checklist, but let a more specific reading of those same blocks set the dates.
    if original and not original.get("domain") and original["dates"]:
        dated_blocks = {d["block"] for d in original["dates"]}
        specific = [f for f in candidates if dated_blocks.intersection(e["block"] for e in f["evidence"])]
        if specific and dated_blocks.issubset({e["block"] for f in specific for e in f["evidence"]}):
            for facts in specific:
                facts["checks"] = original["checks"]
            original = None
    if original:
        yield original
    for facts in candidates:
        if original and original.get("domain") == "공부" and facts["schedule_type"] == "시험일":
            if original["dates"] == facts["dates"] and original.get("start") == facts["start"] and original.get("end") == facts["end"]:
                continue
        yield facts
