"""Interpret calendar tables only when the month, day range and subject have distinct cells."""
import re
from collections import defaultdict
from datetime import date

DAY_RANGE = re.compile(r"(\d{1,2})(?:\(([월화수목금토일])\))?[~～–-](\d{1,2})(?:\(([월화수목금토일])\))?")
TITLE = re.compile(r"(\d{4})(년|학년도)(?:도)?\s*(?:제?([12])학기)?(?:학사)?일정(?:표)?")
WEEKDAYS = "월화수목금토일"


def grid_position(block):
    anchor = block.get("anchor", {})
    if "sheet" in anchor and "row" not in anchor:
        match = re.fullmatch(r"([A-Z]{1,3})([1-9]\d{0,6})", anchor.get("cell", ""))
        if match:
            column = 0
            for char in match[1]:
                column = column * 26 + ord(char) - ord("A") + 1
            return dict(block, anchor=dict(anchor, row=int(match[2]), column=column))
    return block


def merged_spans(blocks):
    spans = {}
    for block in blocks:
        anchor = block.get("anchor", {})
        if "sheet" not in anchor or not isinstance(anchor.get("merged"), str):
            continue
        bounds = anchor["merged"].split(":")
        if len(bounds) != 2:
            continue
        start, end = [grid_position({"anchor":{"sheet":anchor["sheet"], "cell":cell}})["anchor"]
                      for cell in bounds]
        if "column" in start and "column" in end:
            width = end["column"] - start["column"] + 1
            height = end["row"] - start["row"] + 1
            if width > 0 and height > 0:
                spans[anchor["sheet"], bounds[0]] = (width, height)
    return spans


def page_year(blocks, header, month):
    a=header["anchor"]
    if "page" not in a or "bbox" not in a: return None
    x,y,w,h=a["bbox"]
    titles=[]
    for i,b in enumerate(blocks,1):
        pos=b.get("anchor",{})
        if pos.get("page")!=a["page"] or "bbox" not in pos or "table" in pos: continue
        xx,yy,ww,hh=pos["bbox"]
        if xx+ww<x or xx>x+w or not 0<=y-yy-hh<=3*h: continue
        match=TITLE.fullmatch(re.sub(r"[\s–-]","",b["text"]))
        if match and (match[2]=="년" or (match[3]=="1" and 3<=month<=8)
                                 or (match[3]=="2" and 9<=month<=12)):
            titles.append((int(match[1]),i,b))
    return titles[0] if len(titles)==1 else None


def calendar_periods(blocks):
    groups=defaultdict(dict)
    spans=merged_spans(blocks)
    for i,b in enumerate(blocks,1):
        a=grid_position(b).get("anchor",{})
        if type(a.get("row")) is int and type(a.get("column")) is int:
            key=tuple(a.get(k) for k in ("section","page","sheet","slide","object","table"))
            cell=(a["row"],a["column"])
            # Multiple word blocks in an unresolved cell cannot be taken as a whole cell.
            groups[key][cell]=None if cell in groups[key] else (i,b)
    for cells in groups.values():
        headers = {}
        for (row, column), entry in cells.items():
            if row != 1 or not entry or entry[1].get("confidence",100) < 65:
                continue
            index, block = entry
            label = re.sub(r"\s", "", block["text"])
            headers[label] = None if label in headers else (column, index, block)
        month_field=headers.get("월")
        day_field=next((headers[k] for k in ("일","일정","날짜") if k in headers),None)
        subject_field=next((headers[k] for k in ("학사일정","업무","행사명","항목") if k in headers),None)
        if not (month_field and day_field and subject_field): continue
        month=None
        for r in sorted({row for row,col in cells if row>1}):
            if (r,month_field[0]) in cells:
                month=None
                entry=cells[(r,month_field[0])]
                if entry and entry[1].get("confidence",100)>=65:
                    m=re.fullmatch(r"(0?[1-9]|1[0-2])월?",entry[1]["text"].strip())
                    a = entry[1]["anchor"]
                    _, height = spans.get((a.get("sheet"), a.get("cell")), (1, entry[1].get("row_span", 1)))
                    if m and type(height) is int and 1 <= height <= 10000:
                        month = (int(m[1]), r + height, entry)
            if not month or r>=month[1]: continue
            ds=cells.get((r,day_field[0])); subject=cells.get((r,subject_field[0]))
            if not ds or not subject or min(e[1].get("confidence",100) for e in (ds,subject))<65: continue
            title=subject[1]["text"].strip(); compact=re.sub(r"\s","",title)
            event=re.fullmatch(r".{0,70}?(접수|신청|등록|제출)기간(?:\([^)]{1,30}\))?",compact)
            span=DAY_RANGE.fullmatch(re.sub(r"\s","",ds[1]["text"]))
            if not span or not event or re.search("예시|예제|미정|취소|연기",compact): continue
            year=page_year(blocks,month_field[2],month[0])
            try:
                days=[date(year[0] if year else 2000,month[0],int(span[k])) for k in (1,3)]
            except ValueError: continue
            if days[0]>days[1] or (year and any(span[k] and span[k]!=WEEKDAYS[d.weekday()]
                                                   for k,d in zip((2,4),days))): continue
            entries=[month_field[1:],day_field[1:],subject_field[1:],month[2],ds,subject]
            if year: entries.append(year[1:])
            evidence=[dict(block=i,quote=b["text"],anchor=b["anchor"]) for i,b in entries]
            for d,suffix in zip(days,(" 시작"," 마감")):
                category=("제출" if event[1]=="제출" else "신청")+suffix
                iso=d.isoformat() if year else None
                raw=f"{d.month}월 {d.day}일"
                yield dict(title=f"{title} · {category} {raw}",domain="공부",kind="deadline" if suffix==" 마감" else "task",
                           schedule_type=category,source_date=iso,checks=[],point_time=None,start=None,end=None,
                           dates=[dict(raw=raw,month=d.month,day=d.day,date=iso,block=ds[0],quote=ds[1]["text"])],
                           evidence=evidence,reason="표의 월·일 범위와 같은 행의 업무명을 확인했습니다.")
