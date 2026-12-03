import re
import unicodedata


def search_terms(query):
    normalized=unicodedata.normalize("NFKC",query).lower()
    tokens=re.findall(r"[a-z0-9]+(?:[-_.][a-z0-9]+)*|[가-힣]+|[^\W_]",normalized)
    return list(dict.fromkeys(tokens))[:24]


def validate_citations(sources,citations):
    allowed={(s["version"],s["generation"],s["block"]):s["text"] for s in sources}
    return bool(citations) and all(isinstance(c,dict) and isinstance(c.get("quote"),str)
        and isinstance(c.get("version"),str) and type(c.get("generation")) is int and type(c.get("block")) is int
        and c["quote"].strip() and c["quote"] in allowed.get((c.get("version"),c.get("generation"),c.get("block")),"")
        for c in citations)


def snippet(text,terms):
    text=unicodedata.normalize("NFC",text)
    positions=[pos for term in terms if (pos:=text.lower().find(term))>=0]
    start=max(0,min(positions,default=0)-60)
    return text[start:start+240]

# Coordinates can explain evidence but cannot support quantities in the answer.
LOCATOR = re.compile(r"(?<![가-힣\w])(?:블록\s+(?P<block>\d{1,5})(?:\s*[-–~]\s*(?P<last>\d{1,5}))?|"
                     r"표\s+(?P<table>\d{1,5})|(?P<position>\d{1,5})(?P<axis>행|열))")


def without_known_locators(text, sources, citations):
    keys = {(c["version"],c["generation"],c["block"]) for c in citations}
    cells = [s for s in sources if (s["version"],s["generation"],s["block"]) in keys]
    if len({(s["version"],s["generation"]) for s in cells}) != 1:
        return text
    indices = {s["block"] for s in cells}
    positions = {axis:{s.get("cell",{}).get(axis) for s in cells} for axis in ("table","row","column")}

    invalid_locator = False

    def remove(match):
        nonlocal invalid_locator
        if match["block"]:
            first = int(match["block"])
            last = int(match["last"] or first)
            valid = 0 <= last-first < len(indices) and all(n in indices for n in range(first,last+1))
        elif not any("cell" in cell for cell in cells):
            return match.group()
        else:
            axis = "table" if match["table"] else ("row" if match["axis"]=="행" else "column")
            valid = int(match["table"] or match["position"]) in positions[axis]
        if not valid:
            invalid_locator = True
        return ""

    remainder = LOCATOR.sub(remove, text)
    return None if invalid_locator else remainder


def supported_part(sources,part):
    if not isinstance(part,dict) or not isinstance(part.get("text"),str): return False
    cites=part.get("citations")
    if not isinstance(cites,list) or not validate_citations(sources,cites): return False
    cited=" ".join(c["quote"] for c in cites)
    numbers=lambda text:set(re.findall(r"\d+(?:[.,]\d+)*",text))
    content = without_known_locators(part["text"],sources,cites)
    if content is None or numbers(content)-numbers(cited): return False
    return part["status"]!="conflict" or len({(c["version"],c["generation"],c["block"]) for c in cites})>=2
