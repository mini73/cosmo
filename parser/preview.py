"""Render an inert PNG, highlighting one stored evidence region."""
import base64
import io
import json
import sys
import tempfile
from pathlib import Path
from PIL import Image,ImageDraw,ImageOps
from .extract import command


def preview(src,anchor):
    if "attachment" in anchor or "member" in anchor:
        from .followup import member_bytes
        return {"member":base64.b64encode(member_bytes(src,anchor)).decode()}
    Image.MAX_IMAGE_PIXELS=30_000_000
    with tempfile.TemporaryDirectory() as work:
        tmp=Path(work)
        ext=src.suffix.lower()
        if ext==".pdf":
            page=int(anchor["page"])
            info=command("pdfinfo","-f",str(page),"-l",str(page),str(src)).decode()
            import re
            size=re.search(r"Page\s+(?:\d+\s+)?size:\s+([\d.]+) x ([\d.]+)",info)
            if size is None: raise ValueError("페이지 크기 미확인")
            command("pdftoppm","-singlefile","-f",str(page),"-l",str(page),"-scale-to","1200","-png",str(src),str(tmp/"page"))
            with Image.open(tmp/"page.png") as im: img=im.convert("RGB")
            scale_x,scale_y=img.width/float(size[1]),img.height/float(size[2])
        else:
            if ext==".heic":
                target=tmp/"decoded.png";command("heif-convert",str(src),str(target));src=target
            with Image.open(src) as im:
                img=ImageOps.exif_transpose(im).convert("RGB").rotate(int(anchor.get("rotation_ccw",0)),expand=True)
            width,height=img.size
            img.thumbnail((1200,1200))
            scale_x,scale_y=img.width/width,img.height/height
        x,y,w,h=anchor["bbox"]
        ImageDraw.Draw(img).rectangle((x*scale_x,y*scale_y,(x+w)*scale_x,(y+h)*scale_y),outline="#db321f",width=3)
        data=io.BytesIO();img.save(data,"PNG")
        return {"png":base64.b64encode(data.getvalue()).decode()}


if __name__=="__main__":
    print(json.dumps(preview(Path(sys.argv[1]),json.loads(sys.argv[2]))))
