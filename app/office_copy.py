"""Edit a single unambiguous text run in an unsigned OOXML copy."""
import io
import re
from collections import Counter
from xml.dom import minidom
from xml.parsers.expat import ExpatError
from zipfile import BadZipFile, ZipFile

WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


DRAWING = "http://schemas.openxmlformats.org/drawingml/2006/main"
SHEET = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"


def xml_part(source, name):
    xml = source.read(name)
    if len(xml)>2_000_000 or b"\x00" in xml or b"<!DOCTYPE" in xml.upper():
        raise ValueError("지원하지 않는 본문 XML입니다.")
    return minidom.parseString(xml)


def matches(root, namespace, old):
    for node in root.getElementsByTagNameNS(namespace,"t"):
        child=node.firstChild
        if len(node.childNodes)==1 and child.nodeType==node.TEXT_NODE and child.data==old:
            yield child


def edit_candidates(source, fmt, old):
    if fmt in ("docx","pptx"):
        parts = ["word/document.xml"] if fmt=="docx" else [
            name for name in source.namelist() if re.fullmatch(r"ppt/slides/slide[0-9]+\.xml",name)]
        for part in parts:
            doc=xml_part(source,part)
            for node in matches(doc,WORD if fmt=="docx" else DRAWING,old):
                yield part,doc,node
        return
    if fmt!="xlsx":
        raise ValueError("지원하지 않는 Office 형식입니다.")
    refs=Counter()
    for part in source.namelist():
        if not re.fullmatch(r"xl/worksheets/[^/]+\.xml",part):
            continue
        doc=xml_part(source,part)
        for cell in doc.getElementsByTagNameNS(SHEET,"c"):
            kind=cell.getAttribute("t")
            if kind=="s":
                for value in cell.getElementsByTagNameNS(SHEET,"v"):
                    if value.firstChild:
                        refs[int(value.firstChild.data)] += 1
            elif kind=="inlineStr" and not cell.getElementsByTagNameNS(SHEET,"f"):
                for inline in cell.getElementsByTagNameNS(SHEET,"is"):
                    for node in matches(inline,SHEET,old):
                        yield part,doc,node
    part="xl/sharedStrings.xml"
    if part in source.namelist():
        doc=xml_part(source,part)
        for index,entry in enumerate(doc.getElementsByTagNameNS(SHEET,"si")):
            if refs[index]:
                for node in matches(entry,SHEET,old):
                    if refs[index]!=1:
                        raise ValueError("여러 셀이 같은 원문을 참조합니다.")
                    yield part,doc,node


def replace_office_text(raw, fmt, old, new):
    if not all(isinstance(s,str) and 0<len(s)<=1000 for s in (old,new)) or old==new:
        raise ValueError("서로 다른 원문과 새 값을 입력해 주세요.")
    if any(ord(c)<32 for c in new) or new != new.strip():
        raise ValueError("앞뒤 공백이나 제어 문자가 있는 교체는 지원하지 않습니다.")
    output = io.BytesIO()
    try:
        with ZipFile(io.BytesIO(raw)) as source, ZipFile(output,"w") as target:
            entries = source.infolist()
            if len(entries)>1000 or sum(e.file_size for e in entries)>16_000_000:
                raise ValueError("편집 사본 처리 한도 초과")
            if len(set(source.namelist()))!=len(entries) or any("_xmlsignatures/" in e.filename.lower() for e in entries):
                raise ValueError("중복 또는 서명된 문서는 편집할 수 없습니다.")
            candidates=edit_candidates(source,fmt,old)
            selected=next(candidates,None)
            if selected is None or next(candidates,None) is not None:
                raise ValueError("원문이 하나의 텍스트 구간과 정확히 일치해야 합니다.")
            part,doc,node=selected
            node.data=new
            target.comment = source.comment
            for entry in entries:
                data = doc.toxml(encoding="utf-8") if entry.filename==part else source.read(entry)
                target.writestr(entry,data)
    except (BadZipFile,KeyError,ExpatError,RuntimeError) as error:
        raise ValueError("지원하지 않는 Office 사본입니다.") from error
    return output.getvalue()
