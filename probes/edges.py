"""Author additional tuning fixtures, separate from the frozen evaluation data."""
from pathlib import Path
from PIL import Image, ImageFont, ImageDraw
from docx import Document
from openpyxl import Workbook
from pptx import Presentation
from pptx.util import Inches
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader

root = Path("generated/edges")
root.mkdir(exist_ok=True)
for i in range(3):
    code = f"GY-EDGE-{i}"
    footer = f"END-{i}"
    doc=Document()
    doc.add_paragraph(code)
    doc.add_table(2,2).cell(1,1).text=footer
    doc.save(root / f"table-{i}.docx")
    ppt=Presentation()
    slide=ppt.slides.add_slide(ppt.slide_layouts[6])
    slide.shapes.add_table(2,2, Inches(1),Inches(1),Inches(4),Inches(3)).table.cell(1,1).text=footer
    ppt.save(root / f"table-{i}.pptx")
    book=Workbook()
    book.active["B2"]=footer
    book.save(root / f"table-{i}.xlsx")
    img=Image.new("RGB",(600,100),"white")
    ImageDraw.Draw(img).text((8,16),code,fill="black",font_size=36)
    pdf=Canvas(str(root / f"mixed-{i}.pdf"),invariant=1)
    pdf.drawString(72,715,footer)
    pdf.drawImage(ImageReader(img),72,520,width=360,height=60)
    pdf.save()
    img.rotate(90,expand=True).save(root / f"rotated-{i}.png")
    img.resize((36,6)).save(root / f"low-{i}.png")
