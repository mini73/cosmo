"""Read a single ruled table embedded as a raster; keep original page coordinates."""
import re
from PIL import Image, ImageOps, ImageStat

INK = re.compile(b"\x01+(?:\x00{1,4}\x01+)*")


def bands(mask, fraction):
    width,height=mask.size
    raw=mask.tobytes()
    groups=[]
    for y in range(height):
        runs=INK.finditer(raw[y*width:(y+1)*width])
        longest=max(runs,key=lambda m:m.end()-m.start(),default=None)
        if longest is None or longest.end()-longest.start()<width*fraction: continue
        if groups and y-groups[-1][1]<=4:
            groups[-1][1]=y
        else:
            groups.append([y,y,longest.start(),longest.end()])
    return groups


def cells(image):
    if max(image.size)>2600 or min(image.size)<100: return []
    mask=image.convert("L").point(lambda x:int(x<195))
    rows=bands(mask,.52)
    if not 4<=len(rows)<=42: return []
    left=min(r[2] for r in rows)
    right=max(r[3] for r in rows)
    if abs(rows[0][2]-left)>4 or abs(rows[-1][2]-left)>4: return []
    if any(abs(r[3]-right)>4 for r in rows): return []
    vertical=bands(mask.transpose(Image.Transpose.TRANSPOSE),.65)
    cuts=[(x+end)//2 for x,end,start,stop in vertical
          if end-x<6 and left+14<x<right-14 and start<=rows[1][1]+4 and stop>=rows[-1][0]-4]
    if not 1<=len(cuts)<=10: return []
    columns=[left,*cuts,right]
    if any(min(abs(r[2]-x) for x in columns)>4 for r in rows): return []
    header_end=rows[0][1] if rows[0][1]-rows[0][0]>7 else None
    if header_end:
        rows=[[rows[0][0]]*2+[left,right],[header_end]*2+[left,right],*rows[1:]]
    cells=[]
    for col,(x,end) in enumerate(zip(columns,columns[1:]),1):
        edges=[(i,r) for i,r in enumerate(rows) if r[2]<=x+4]
        for (i,top),(j,bottom) in zip(edges,edges[1:]):
            box=(x+3,top[1]+2,end-2,bottom[0]-1)
            if box[2]-box[0]<8 or box[3]-box[1]<8: return []
            cells.append((i+1,col,j-i,box))
    return sorted(cells) if len(cells)<=128 else []


def read_cells(image, layout, path, recognize):
    """Batch deskew-free cell crops into separated lines for one local OCR pass per batch."""
    for offset in range(0,len(layout),16):
        batch=layout[offset:offset+16]
        crops=[]
        for _,_,_,box in batch:
            crop=image.crop(box).convert("L")
            if ImageStat.Stat(crop).median[0]<128: crop=ImageOps.invert(crop)
            crop.thumbnail((640,90))
            crops.append(ImageOps.autocontrast(crop))
        width=max(c.width for c in crops)+24
        heights=[c.height+18 for c in crops]
        montage=Image.new("L",(width,sum(heights)),255)
        ends=[]; y=0
        for crop,height in zip(crops,heights):
            montage.paste(crop,(12,y+9));y+=height;ends.append(y)
        montage.save(path)
        rows=recognize(path,"6")
        for i,(r,c,span,box) in enumerate(batch):
            top=ends[i-1] if i else 0
            words=[w for w in rows if top<=int(w["top"]) and int(w["top"])+int(w["height"])<=ends[i]]
            if words:
                yield r,c,span,box," ".join(w["text"] for w in words),min(float(w["conf"]) for w in words)
