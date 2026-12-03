import re
from datetime import datetime,timedelta
from decimal import Decimal,InvalidOperation

BUILTIN={0:"General",1:"0",2:"0.00",3:"#,##0",4:"#,##0.00",9:"0%",10:"0.00%",14:"m/d/yy",49:"@"}


def displayed(raw,code,date1904=False):
    if raw is None or code in ("General","@"): return raw,True
    try: number=Decimal(raw)
    except InvalidOperation: return raw,True
    if code in ("m/d/yy","yyyy-mm-dd","yyyy/mm/dd"):
        days=int(number)
        if not date1904 and days==60: return "1900-02-29",False
        origin=datetime(1904,1,1) if date1904 else datetime(1899,12,31) if days<60 else datetime(1899,12,30)
        dt=origin+timedelta(days=days)
        if code=="m/d/yy": return f"{dt.month}/{dt.day}/{dt.year%100:02}",True
        return dt.strftime("%Y-%m-%d" if "-" in code else "%Y/%m/%d"),True
    match=re.fullmatch(r'(#,##)?0(?:\.(0+))?(%)?(?:\s*"([^"]*)")?',code or "")
    if not match: return raw,False
    digits=len(match[2] or "")
    value=number*100 if match[3] else number
    return format(value,("," if match[1] else "")+f".{digits}f")+(match[3] or "")+(" "+match[4] if match[4] else ""),True
