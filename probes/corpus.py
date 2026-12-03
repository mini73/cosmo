"""Generate synthetic, locally authored fixtures. Run once per empty output folder."""
import hashlib
import json
from pathlib import Path
from docx import Document
from pptx import Presentation
from openpyxl import Workbook
from PIL import Image, ImageDraw
from reportlab.pdfgen.canvas import Canvas

def generate(root):
    root.mkdir(exist_ok=False)
    manifest, answers = [], []
    for i in range(150):
        fmt = ("txt", "md", "csv", "html", "pdf", "docx", "pptx", "xlsx", "png", "jpg", "webp")[i % 11]
        split = "eval" if i < 30 else "tune"
        path = root / f"{split}-{i:03}.{fmt}"
        code = f"GY-{i:03}"
        value = f"Room {1000+i}"
        line = f"{code} | {value}"
        anchor = "line 1"
        if fmt in ("txt", "md", "csv", "html"):
            body = {"txt":line,"md":"# "+line,"csv":"code,room\n"+code+","+value,
                    "html":"<!doctype html><meta charset=utf-8><p>"+line+"</p>"}[fmt]
            path.write_text(body, encoding="utf8")
            anchor = {"csv":"B2","html":"paragraph 1"}.get(fmt,anchor)
        elif fmt == "pdf":
            writer = Canvas(str(path), invariant=1)
            writer.drawString(72,720,line)
            writer.save()
            anchor = "page 1"
        elif fmt == "docx":
            writer = Document()
            writer.add_paragraph(line)
            writer.save(path)
            anchor = "paragraph 1"
        elif fmt == "pptx":
            writer = Presentation()
            writer.slides.add_slide(writer.slide_layouts[0]).shapes.title.text = line
            writer.save(path)
            anchor = "slide 1"
        elif fmt == "xlsx":
            writer = Workbook()
            writer.active.append([code,value])
            writer.save(path)
            anchor = "Sheet!B1"
        else:
            img = Image.new("RGB",(480,90),"white")
            ImageDraw.Draw(img).text((12,15),line,fill="black",font_size=30)
            img.save(path)
            anchor = "image top left"
        manifest.append({"file":path.name,"sha256":hashlib.sha256(path.read_bytes()).hexdigest(),"split":split})
        if split == "eval":
            answers.append({"question":f"{code}의 지정 장소는 어디입니까?", "file":path.name,"anchor":anchor,"answer":value})
    for i in range(10):
        answers.append({"question":f"미등록 코드 Z-{i:03}의 장소는?", "file":None})
    for name, data in [("manifest",manifest),("evaluation",answers)]:
        (root / (name+".json")).write_text(json.dumps(data,ensure_ascii=False,indent=2))
if __name__ == "__main__":
    generate(Path("generated"))
