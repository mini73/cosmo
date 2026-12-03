from .display import BUILTIN,displayed
import posixpath
import re
from zipfile import ZipFile
from xml.etree import ElementTree as ET


def text(node):
    return "".join(t.text or "" for t in node.findall(".//{*}t"))


def local(node):
    return node.tag.rsplit("}",1)[-1]


def numbered(names,pattern):
    return sorted((n for n in names if re.fullmatch(pattern,n)),key=lambda n:int(re.search(r"(\d+)\.xml$",n)[1]))


def cells(table,base,emit):
    for r,row in enumerate(table.findall("{*}tr"),1):
        col=1
        for cell in row.findall("{*}tc"):
            span=cell.find(".//{*}gridSpan")
            width=int(next(iter(span.attrib.values()))) if span is not None else int(cell.get("gridSpan","1"))
            addr=cell.find("{*}cellAddr")
            row_index=int(addr.get("rowAddr"))+1 if addr is not None else r
            if addr is not None: col=int(addr.get("colAddr"))+1
            size=cell.find("{*}cellSpan")
            if size is not None: width=int(size.get("colSpan","1"))
            vmerge=cell.find("{*}tcPr/{*}vMerge")
            vertical=next(iter(vmerge.attrib.values()),"continue") if vmerge is not None else None
            emit(text(cell),dict(base,row=row_index,column=col),column_span=width,
                 row_span=int(size.get("rowSpan","1")) if size is not None else int(cell.get("rowSpan","1")),
                 vertical_merge=vertical)
            col+=width


def extract_office(src,ext,emit,loss):
    with ZipFile(src) as z:
        members=z.infolist()
        if len(members)>12000 or sum(i.file_size for i in members)>250_000_000:
            raise ValueError("압축 해제 한도 초과")
        names=z.namelist()
        def xml(name):
            info=z.getinfo(name)
            if info.file_size>40_000_000: raise ValueError("XML 크기 한도 초과")
            return ET.fromstring(z.read(name))
        if ext=="docx":
            body=xml("word/document.xml").find("{*}body")
            for i,node in enumerate(body,1):
                if local(node)=="p":
                    style=node.find("{*}pPr/{*}pStyle")
                    emit(text(node),{"paragraph":i},style=next(iter(style.attrib.values()),None) if style is not None else None)
                elif local(node)=="tbl": cells(node,{"table":i},emit)
            if "word/comments.xml" in names: loss("주석 별도 추출 미지원")
        elif ext=="pptx":
            def target(base,rel):
                value=rel.get("Target")
                return value.lstrip("/") if value.startswith("/") else posixpath.normpath(posixpath.join(base,value))
            refs={r.get("Id"):target("ppt",r) for r in xml("ppt/_rels/presentation.xml.rels")
                  if r.get("TargetMode")!="External"}
            slides=xml("ppt/presentation.xml").findall("{*}sldIdLst/{*}sldId")
            for i,slide in enumerate(slides,1):
                rid=next(value for key,value in slide.attrib.items() if key.endswith("}id"))
                name=refs[rid]
                tree=xml(name)
                for j,obj in enumerate(tree.findall(".//{*}spTree/*"),1):
                    for t,table in enumerate(obj.findall(".//{*}tbl"),1): cells(table,{"slide":i,"object":j,"table":t},emit)
                    if obj.find(".//{*}tbl") is None: emit(text(obj),{"slide":i,"object":j})
                folder,part=posixpath.split(name)
                links=folder+"/_rels/"+part+".rels"
                if links in names:
                    for rel in xml(links):
                        if rel.get("Type","").endswith("/notesSlide") and rel.get("TargetMode")!="External":
                            emit(text(xml(target(folder,rel))),{"slide":i,"notes":True})
                if tree.find(".//{*}timing") is not None: loss(f"슬라이드 {i} 애니메이션 미보존")
            if any("/charts/" in n for n in names): loss("차트 시각 정보 미보존")
        elif ext=="hwpx":
            for i,name in enumerate(numbered(names,r"Contents/section\d+\.xml"),1):
                for j,p in enumerate(xml(name).findall("{*}p"),1):
                    anchor={"section":i,"paragraph":j}
                    table_index=0
                    for run in p.findall("{*}run"):
                        for node in run:
                            if local(node)=="t": emit("".join(node.itertext()),anchor)
                            elif local(node)=="tbl":
                                table_index+=1
                                cells(node,dict(anchor,table=table_index),emit)
                            elif local(node) not in ("secPr","ctrl"): loss(f"문단 {j} {local(node)} 미지원")
        elif ext=="xlsx":
            book=xml("xl/workbook.xml")
            rel={r.get("Id"):r.get("Target") for r in xml("xl/_rels/workbook.xml.rels")}
            strings=[text(x) for x in xml("xl/sharedStrings.xml")] if "xl/sharedStrings.xml" in names else []
            formats=dict(BUILTIN)
            styles=[]
            if "xl/styles.xml" in names:
                sheet_styles=xml("xl/styles.xml")
                for fmt in sheet_styles.findall("{*}numFmts/{*}numFmt"):
                    formats[int(fmt.get("numFmtId"))]=fmt.get("formatCode")
                styles=[formats.get(int(x.get("numFmtId","0"))) for x in sheet_styles.findall("{*}cellXfs/{*}xf")]
            props=book.find("{*}workbookPr")
            date1904=props is not None and props.get("date1904") in ("1","true")
            for sheet in book.findall(".//{*}sheet"):
                rid=next(v for k,v in sheet.attrib.items() if k.endswith("}id"))
                target=rel[rid]
                name=target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join("xl",target))
                tree=xml(name)
                for cell in tree.findall(".//{*}c"):
                    typ=cell.get("t");raw=cell.findtext("{*}v")
                    value=strings[int(raw)] if typ=="s" and raw is not None else text(cell) if typ=="inlineStr" else raw
                    formula=cell.findtext("{*}f")
                    style=int(cell.get("s","0"))
                    code=styles[style] if style<len(styles) else "General"
                    shown,known=displayed(value,code,date1904) if typ in (None,"n") else (value,True)
                    if not known: loss("지원하지 않는 셀 표시 형식 "+str(code))
                    emit(shown or "",{"sheet":sheet.get("name"),"cell":cell.get("r")},stored=raw,
                         formula=formula,format_code=code,empty=value is None,
                         cache_status="저장 당시 값 · 최신성 미검증" if formula is not None else None)
                for merged in tree.findall(".//{*}mergeCell"):
                    emit("",{"sheet":sheet.get("name"),"merged":merged.get("ref")},merged=True)

        if any("/media/" in name or name.startswith("BinData/") for name in names):
            loss("포함 이미지·도형의 시각 내용 미추출")
