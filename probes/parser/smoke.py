"""Run inside the isolated parser image with /inputs read-only and /results writable."""
import json
import subprocess
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from PIL import Image, ImageDraw, ImageFont

source, results = Path("/inputs"), Path("/results")
def run(*args):
    return subprocess.run(args, capture_output=True, text=True, check=True, timeout=45).stdout

def convert(src, fmt, folder):
    run("soffice", "--headless", "--convert-to", fmt, "--outdir", str(folder), str(src))
    path = folder / (src.stem + "." + fmt.split(":")[0])
    assert path.is_file(), path.name
    return path

for ext, target in [("docx","doc"),("pptx","ppt"),("xlsx","xls")]:
    for src in sorted(source.glob("*."+ext))[:3]:
        old = convert(src, target, results)
        restored = convert(old, ext, Path("/tmp"))
        with ZipFile(restored) as z:
            texts = " ".join(" ".join(ET.fromstring(z.read(n)).itertext())
                             for n in z.namelist() if n.endswith(".xml"))
        assert "GY-"+src.stem.split("-")[1] in texts, restored
    print(target, "3 synthetic round trips recovered the unique code", flush=True)
for i,src in enumerate(sorted(source.glob("*.png"))[:3]):
    jpg=results / f"korean-{i}.jpg"
    img=Image.new("RGB",(750,160),"white")
    font=ImageFont.truetype("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",48)
    ImageDraw.Draw(img).text((20,20),f"자료 검색 TEST {i}",font=font,fill="black")
    img.save(jpg)
    heic=results / f"korean-{i}.heic"
    run("heif-enc","-o",str(heic),str(jpg))
    png=Path("/tmp") / f"decoded-{i}.png"
    run("heif-convert",str(heic),str(png))
    text=run("tesseract",str(png),"stdout","-l","kor+eng","--psm","7")
    assert "자료검색" in "".join(text.split()) and "TEST" in text,text
    pdf=results / f"scanned-{i}.pdf"
    img.save(pdf)
    assert not run("pdftotext",str(pdf),"-").strip()
    run("pdftoppm","-f","1","-l","1","-scale-to","1000","-png",str(pdf),"/tmp/scanned")
    assert "TEST" in run("tesseract","/tmp/scanned-1.png","stdout","-l","kor+eng","--psm","7")
print("3 HEIC and 3 scanned PDFs: Korean/English OCR passed")
for ext in ("txt","md","html","csv","pdf","docx","pptx","xlsx","png","jpg","webp"):
    for src in sorted(source.glob("*."+ext))[:3]:
        code="GY-"+src.stem.split("-")[1]
        if ext in ("txt","md","html","csv"): assert code in src.read_text()
        elif ext=="pdf": assert code in run("pdftotext",str(src),"-")
        elif ext in ("png","jpg","webp"): Image.open(src).load()
        else:
            with ZipFile(src) as z: assert any(code.encode() in z.read(n) for n in z.namelist() if n.endswith(".xml"))
    print(ext,"3 files opened")
losses = []
for i in range(3):
    edge = source / "edges"
    expected = f"END-{i}"
    for ext,target in [("docx","doc"),("pptx","ppt"),("xlsx","xls")]:
        old = convert(edge / f"table-{i}.{ext}",target,results)
        restored = convert(old,ext,Path("/tmp"))
        with ZipFile(restored) as z:
            if ext == "xlsx":
                xml=ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
                cell=xml.find(".//{*}c[@r='B2']")
                if cell.attrib.get("t")=="s":
                    strings=ET.fromstring(z.read("xl/sharedStrings.xml"))
                    value="".join(strings[int(cell.find("{*}v").text)].itertext())
                else: value="".join(cell.itertext())
            else:
                name="word/document.xml" if ext=="docx" else "ppt/slides/slide1.xml"
                table=ET.fromstring(z.read(name)).find(".//{*}tbl")
                if table is None:
                    losses.append((ext, expected, "table structure missing"))
                    continue
                value="".join(table.findall("{*}tr")[1].findall("{*}tc")[1].itertext())
            assert value.strip()==expected,(ext,value,expected)
    pdf=edge / f"mixed-{i}.pdf"
    assert run("pdftotext",str(pdf),"-").strip()==expected
    run("pdfimages","-png",str(pdf),"/tmp/image")
    text=run("tesseract","/tmp/image-000.png","stdout","-l","eng","--psm","7")
    assert f"GY-EDGE-{i}" in text,text
    rotated=Image.open(edge / f"rotated-{i}.png").rotate(-90,expand=True)
    rotated.save("/tmp/upright.png")
    assert f"GY-EDGE-{i}" in run("tesseract","/tmp/upright.png","stdout","--psm","7")
    weak=run("tesseract",str(edge/f"low-{i}.png"),"stdout","--psm","7").strip()
    print("low-resolution recognized expected text:", weak==f"GY-EDGE-{i}")
print("3 mixed PDFs: native text and image OCR disjoint. Legacy structure losses:", losses)
if losses: raise SystemExit(2)
