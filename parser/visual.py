import csv
import io
from xml.etree import ElementTree as ET
from PIL import Image, ImageOps
from .extract import command
from .grid import grids,cell_anchor
from .ruled_image import cells as ruled_cells, read_cells


def words(src,psm="6"):
    raw=command("tesseract",str(src),"stdout","-l","kor+eng","--psm",psm,"tsv")
    return [r for r in csv.DictReader(io.StringIO(raw.decode()),delimiter="\t",quoting=csv.QUOTE_NONE)
            if r.get("text","").strip() and r["level"]=="5"]


def quality(rows):
    length = sum(len(r["text"]) for r in rows)
    return sum(len(r["text"])*max(0, float(r["conf"])) for r in rows) / max(1, length)


def confident_characters(rows):
    return sum(len(r["text"]) for r in rows if float(r["conf"]) >= 45)


def retry_sparse_layout(path, rows):
    baseline = quality(rows)
    if baseline >= 45:
        return rows
    # Sparse layouts can otherwise turn the space between text regions into noise.
    try:
        sparse = words(path, "11")
    except ValueError:
        return rows
    if quality(sparse) > baseline and confident_characters(sparse) >= confident_characters(rows):
        return sparse
    return rows


def ocr(src,emit,loss,area,offset=(0,0),scale=(1,1),native=(),rows=None):
    if rows is None: rows=words(src)
    if not rows:
        loss("영역 본문 미인식 "+str(area))
    def emit_word(text, rect, confidence):
        left, top, width, height = rect
        box = [offset[0]+left*scale[0], offset[1]+top*scale[1], width*scale[0], height*scale[1]]
        emit(text, dict(area, bbox=box), method="ocr", confidence=confidence)
        if confidence < 45:
            loss("낮은 OCR 신뢰도 "+str(area))

    pending = None
    for row in rows:
        left, top, width, height = (int(row[k]) for k in ("left", "top", "width", "height"))
        x, y = offset[0] + left * scale[0], offset[1] + top * scale[1]
        w, h = width * scale[0], height * scale[1]
        hidden = any(a <= x+w/2 <= a+c and b <= y+h/2 <= b+d for a,b,c,d in native)
        text = row["text"]
        line = (row["block_num"], row["par_num"], row["line_num"])
        confidence = float(row["conf"])
        if pending:
            word, (px, py, pw, ph), low = pending
            gap = left - (px + pw)
            # Tesseract can report individual Hangul glyphs as separate TSV words.
            if (not hidden and line == previous_line and "가" <= word[-1] <= "힣"
                    and "가" <= text[0] <= "힣" and left >= px
                    and -min(width, pw)/2 <= gap <= 0.5 * max(previous_height, height)):
                right, bottom = max(px+pw, left+width), max(py+ph, top+height)
                top = min(py, top)
                pending = (word+text, (px, top, right-px, bottom-top), min(low, confidence))
                previous_height = height
                continue
            emit_word(*pending)
        pending = None if hidden else (text, (left, top, width, height), confidence)
        previous_line, previous_height = line, height
    if pending:
        emit_word(*pending)


def visual(src,ext,tmp,emit,loss):
    Image.MAX_IMAGE_PIXELS=30_000_000
    if ext!="pdf":
        if ext=="heic":
            with src.open("rb") as f: head=f.read(32)
            if head[4:8]!=b"ftyp": raise ValueError("HEIC 시그니처 불일치")
            dest=tmp/"heic.png";command("heif-convert",str(src),str(dest));src=dest
        with Image.open(src) as img:
            expected={"jpg":"JPEG","jpeg":"JPEG","heic":"PNG","png":"PNG","webp":"WEBP"}[ext]
            if img.format!=expected: raise ValueError("이미지 형식 불일치")
            dest=tmp/"upright.png"; ImageOps.exif_transpose(img).save(dest)
        rows=words(dest)
        rotation=0
        if img.height>2*img.width or not rows:
            best=quality(rows) if any(len(r["text"])>=3 for r in rows) else 0
            with Image.open(dest) as upright:
                for angle in (-90,90):
                    candidate=tmp/f"rotate-{angle}.png"
                    upright.rotate(angle,expand=True).save(candidate)
                    results=words(candidate)
                    if quality(results)>best:
                        rows,rotation,best=results,angle,quality(results)
        scale=(1,1)
        with Image.open(dest) as upright:
            width,height=upright.size
            if not rotation and height<=40 and width>=2*height and width*height<=100_000:
                zoom=4
                enlarged=tmp/"line.png"
                gray=ImageOps.autocontrast(upright.convert("L"))
                gray=gray.resize((width*zoom,height*zoom),Image.Resampling.LANCZOS)
                ImageOps.expand(gray,border=12,fill=255).save(enlarged)
                retry=words(enlarged,"7")
                if retry and (not rows or quality(retry)>quality(rows)):
                    rows=retry
                    for row in rows:
                        row["left"]=int(row["left"])-12
                        row["top"]=int(row["top"])-12
                    scale=(1/zoom,1/zoom)
            elif not rotation and height > 40 and rows:
                rows = retry_sparse_layout(dest, rows)
            if not rows: loss(f"OCR 판독 불가 · 원본 {width}×{height}픽셀")
        ocr(dest,emit,loss,{"image":1,"space":"oriented pixels","rotation_ccw":rotation},scale=scale,rows=rows)
        return
    with src.open("rb") as f:
        if not f.read(5)==b"%PDF-": raise ValueError("PDF 시그니처 불일치")
    output=tmp/"layout.xml"
    command("pdftohtml","-xml","-zoom","1","-hidden",str(src),str(output))
    recovered=[]
    attempted_cells=0
    for page in ET.parse(output).getroot().findall("page"):
        n=int(page.get("number"));native=[]
        tables=[]
        if page.findall("text"):
            svg=tmp/"page.svg"
            command("pdftocairo","-svg","-f",str(n),"-l",str(n),str(src),str(svg))
            tables=grids(svg)
        for node in page.findall("text"):
            value="".join(node.itertext()).strip()
            if not value: continue
            rect=[float(node.get(k)) for k in ("left","top","width","height")]
            native.append(rect);emit(value,{"page":n,"bbox":rect,**cell_anchor(tables,rect)},method="native")
        images=page.findall("image")
        for image_index,node in enumerate(images,1):
            path=tmp / node.get("src").split("/")[-1]
            rows = None
            with Image.open(path) as img:
                width, height = img.size
                # Large camera scans contain far more pixels than printed glyphs require.
                if not native and len(images) == 1 and max(img.size) > 3200:
                    scan = img.convert("L")
                    scan.thumbnail((3200, 3200), Image.Resampling.LANCZOS)
                    path = tmp/"scan.png"
                    ImageOps.autocontrast(scan).save(path)
                    width, height = scan.size
                    rows = retry_sparse_layout(path, words(path))
                scale=(float(node.get("width"))/width,float(node.get("height"))/height)
                # Table coordinates are a second reading; keep the original OCR locators stable.
                layout=ruled_cells(img)
                if layout and attempted_cells + len(layout) <= 256:
                    attempted_cells += len(layout)
                    sx=float(node.get("width"))/img.width
                    sy=float(node.get("height"))/img.height
                    try:
                        readings = list(read_cells(img,layout,tmp/"cells.png",words))
                    except (ValueError, OSError):
                        readings = []
                        loss(f"{n}쪽 표 셀 OCR 판독 불가")
                    for row,col,span,box,text,confidence in readings:
                        x,y,right,bottom=box
                        anchor=dict(page=n,table="image-"+str(image_index),row=row,column=col,
                                    bbox=[float(node.get("left"))+sx*x,float(node.get("top"))+sy*y,
                                          sx*(right-x),sy*(bottom-y)])
                        recovered.append((text,anchor,span,confidence))
            ocr(path,emit,loss,{"page":n},(float(node.get("left")),float(node.get("top"))),scale,native,rows=rows)
        if not native and not images: loss(f"{n}쪽 본문 미인식")
    for text,anchor,span,confidence in recovered:
        emit(text,anchor,method="ocr-table",row_span=span,confidence=confidence)
    loss("무테·비정형 PDF 표의 셀 관계는 미검증")
