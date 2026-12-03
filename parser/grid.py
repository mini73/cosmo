"""Recognize a rectangular ruled grid; retain coordinates for all other layouts."""
import re
from bisect import bisect_right
from collections import defaultdict
from xml.etree import ElementTree as ET

NUMBER=r"[-+]?(?:\d*\.\d+|\d+)"
SEGMENT=re.compile(rf"M\s+({NUMBER})\s+({NUMBER})\s+L\s+({NUMBER})\s+({NUMBER})")


def grids(svg):
    horizontal=defaultdict(set);vertical=defaultdict(set)
    for path in ET.parse(svg).getroot().findall(".//{*}path"):
        if "fill:none;" not in path.get("style",""): continue
        transform=path.get("transform","matrix(1,0,0,1,0,0)")
        if not transform.startswith("matrix("): continue
        values=[float(v) for v in re.findall(NUMBER,transform)]
        if len(values)!=6 or values[1] or values[2]: continue
        a,_,_,d,e,f=values
        for coords in SEGMENT.findall(path.get("d","")):
            x,y,u,v=map(float,coords)
            x,u=round(a*x+e,2),round(a*u+e,2)
            y,v=round(d*y+f,2),round(d*v+f,2)
            if x==u and y!=v: vertical[tuple(sorted((y,v)))].add(x)
            elif y==v and x!=u: horizontal[tuple(sorted((x,u)))].add(y)
    result=[]
    for (left,right),ys in horizontal.items():
        if len(ys)<3: continue
        xs=vertical.get((min(ys),max(ys)),set())
        if len(xs)>=3 and min(xs)==left and max(xs)==right: result.append((sorted(xs),sorted(ys)))
    return result


def cell_anchor(tables,rect):
    x,y,w,h=rect
    for i,(xs,ys) in enumerate(tables,1):
        if xs[0]<=x+w/2<xs[-1] and ys[0]<=y+h/2<ys[-1]:
            return {"table":i,"column":bisect_right(xs,x+w/2),"row":bisect_right(ys,y+h/2)}
    return {}
