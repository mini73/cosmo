"""Recover flat Word 97 table cells only when the binary and converted stories agree."""
import json
import struct
import olefile


def u32(data, offset):
    return struct.unpack_from("<I", data, offset)[0]


def field(table, fib, index):
    offset, size = struct.unpack_from("<II", fib, 154 + 8 * index)
    if offset + size > len(table):
        raise ValueError("invalid Word table stream offset")
    return table[offset:offset + size]


def paragraph_runs(word, table):
    # FibRgFcLcb97.fcPlcfBtePapx -> 512-byte PapxFkp pages.
    plc = field(table, word, 13)
    if len(plc) % 8 != 4:
        return
    pages = (len(plc) - 4) // 8
    for (page,) in struct.iter_unpack("<I", plc[4*(pages+1):]):
        fkp = word[512*page:512*(page+1)]
        count = fkp[511]
        if not 0 < count <= 29:
            raise ValueError("invalid paragraph page")
        bounds = struct.unpack_from(f"<{count+1}I", fkp)
        for i in range(count):
            pos = 2 * fkp[4*(count+1) + 13*i]
            props = b""
            if pos:
                length = fkp[pos]
                if length:
                    end = pos + length * 2
                    pos += 1
                else:
                    end = pos + 2 + fkp[pos+1] * 2
                    pos += 2
                if end > 511:
                    raise ValueError("invalid paragraph properties")
                props = fkp[pos+2:end]  # skip paragraph style index
            yield bounds[i], bounds[i+1], props


def simple_row_size(props):
    # Require the actual top-level row-end properties and a cell definition.
    # Unknown layouts, nested tables and merged cells stay on the conversion path.
    prefix = bytes.fromhex("16240117240149660100000008d6")
    if props.startswith(prefix):
        pos = len(prefix)
        size = struct.unpack_from("<H",props,pos)[0]
        count = props[pos+2]
        first = pos + 3 + 2*(count+1)
        if 1 <= count <= 63 and size == 2+2*(count+1)+20*count and first+20*count <= len(props):
            if all(not (struct.unpack_from("<H",props,first+20*i)[0] & 0x63) for i in range(count)):
                return count
    return None


def binary_story(src, block_limit):
    with olefile.OleFileIO(src) as ole:
        if ole.get_size("WordDocument") > 32_000_000:
            return
        word = ole.openstream("WordDocument").read()
        flags = struct.unpack_from("<H", word, 10)[0]
        name = "1Table" if flags & 0x200 else "0Table"
        if flags & 0x8100 or ole.get_size(name) > 32_000_000:
            return
        table = ole.openstream(name).read()
    clx = field(table, word, 33)
    # One uncompressed, unmodified Unicode piece, covering only the main story.
    start, end = struct.unpack_from("<II",word,24)
    if (len(clx)!=21 or clx[:9]!=bytes.fromhex("021000000000000000")
            or u32(clx,9)!=u32(word,76) or u32(clx,15)!=start
            or end-start!=2*u32(word,76) or end>len(word) or clx[19:]!=b"\0\0"):
        return
    story=[]
    cells=[]
    body_index=0
    saw_table=False
    row=0
    cursor=start
    for left,right,props in paragraph_runs(word,table):
        if len(story)+len(cells)>block_limit: return
        if left>=end: break
        if left!=cursor or not left<right<=end: return
        cursor=right
        value=word[left:right].decode("utf-16le")
        if value.endswith("\x07") and props.startswith(bytes.fromhex("162401")):
            if props.startswith(bytes.fromhex("162401172401")):
                if value!="\x07" or len(cells)!=simple_row_size(props): return
                if not row: body_index+=1
                saw_table=True
                row+=1
                for col,cell in enumerate(cells,1):
                    story.append((cell,dict(table=body_index,row=row,column=col)))
                cells=[]
            elif props.startswith(bytes.fromhex("162401496601000000")):
                cells.append(value[:-1])
            else: return
        elif value.endswith("\r") and not cells and "\x07" not in value:
            row=0
            body_index+=1
            story.append((value[:-1],None))
        else: return
    if cursor==end and not cells and saw_table and len(story)<=block_limit:
        return story


def recover_cells(src, blocks, block_limit, byte_limit):
    try:
        story=binary_story(src, block_limit)
    except (OSError, ValueError, KeyError, IndexError, struct.error):
        return
    if not story:
        return
    mapped=[]
    index=0
    for text,anchor in story:
        current=blocks[index] if index<len(blocks) else None
        if current and current["text"]==text and (text or current["anchor"]==anchor):
            if "table" in current["anchor"] and current["anchor"]!=anchor:
                return
            mapped.append(dict(current,anchor=anchor) if anchor else current)
            index+=1
        elif current and current["text"]=="" and "table" in current["anchor"]:
            return
        elif not text and anchor:
            mapped.append(dict(text="",anchor=anchor))
        elif text:
            return
    if index!=len(blocks):
        return
    if sum(80 + len(json.dumps(b, ensure_ascii=False).encode()) for b in mapped) <= byte_limit:
        blocks[:]=mapped
