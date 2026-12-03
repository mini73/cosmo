"""Frozen inputs from /inputs. Run inside the isolated product parser."""
from pathlib import Path
from tempfile import TemporaryDirectory
from PIL import Image,ImageDraw,ImageFont
from parser.extract import extract
import sys
import subprocess
from zipfile import ZipFile

root=Path('/inputs')
def table(blocks):
    return [(b['anchor'].get('row'),b['anchor'].get('column'),b['text']) for b in blocks if 'table' in b['anchor']]

def doc():
    for i in range(3):
        src=root/f'edges/table-{i}.docx'
        expected=table(extract(src)['blocks'])
        assert expected==[(1,1,''),(1,2,''),(2,1,''),(2,2,f'END-{i}')]
        result=extract(root/f'conversions/table-{i}.doc')['blocks']
        assert table(result)==expected, result
        assert result[0]['text']==f'GY-EDGE-{i}'
    with TemporaryDirectory() as folder:
        tmp=Path(folder)
        source=tmp/'separate.docx'
        with ZipFile(root/'edges/table-0.docx') as original, ZipFile(source,'w') as copy:
            for entry in original.infolist():
                data=original.read(entry)
                if entry.filename=='word/document.xml':
                    table_xml=data[data.index(b'<w:tbl>'):data.index(b'</w:tbl>')+8]
                    between=b'<w:p><w:r><w:t>between</w:t></w:r></w:p>'
                    data=data.replace(table_xml,table_xml+between+table_xml.replace(b'END-0',b'SECOND'))
                copy.writestr(entry,data)
        subprocess.run(['soffice','-env:UserInstallation='+(tmp/'profile').as_uri(),'--headless',
                        '--convert-to','doc','--outdir',folder,str(source)],check=True)
        blocks=extract(tmp/'separate.doc')['blocks']
        assert [(b['anchor']['table'],b['text']) for b in blocks if b['anchor'].get('column')==2 and b['anchor']['row']==2]==[(2,'END-0'),(4,'SECOND')],blocks
        assert any(b['text']=='between' and 'table' not in b['anchor'] for b in blocks)
    print('DOC and DOCX: paragraph and all 4 cells match, 3/3')

def korean_word_boxes():
    from parser.visual import ocr
    rows = [
        dict(text=text, left=x, top=10, width=12, height=16, conf=confidence,
             block_num="1", par_num="1", line_num=line)
        for text, x, confidence, line in [
            ("자", 0, 95, "1"), ("료", 14, 40, "1"), ("검색", 36, 97, "1"),
            ("결과", 49, 96, "2"), ("TEST", 63, 98, "2"),
        ]
    ]
    blocks, losses = [], []
    def emit(text, anchor, **meta):
        blocks.append((text, anchor["bbox"], meta["confidence"]))
    ocr(None, emit, losses.append, {"page": 2}, offset=(5, 2), scale=(0.5, 0.5), rows=rows)
    assert [b[0] for b in blocks] == ["자료", "검색", "결과", "TEST"]
    assert blocks[0][1:] == ([5, 7, 13, 8], 40) and losses
    blocks.clear()
    ocr(None, emit, losses.append, {"page": 2}, native=[(13, 9, 14, 18)], rows=rows)
    assert [b[0] for b in blocks] == ["자", "검색", "결과", "TEST"]


def sparse_layout_keeps_readable_text():
    from unittest.mock import patch
    from parser.visual import retry_sparse_layout
    noisy = [{"text": "제목", "conf": 90}, {"text": "xxxxxx", "conf": 0}]
    for alternative, expected in [
        ([{"text": "제", "conf": 99}], noisy),
        ([{"text": "제목 본문", "conf": 85}], [{"text": "제목 본문", "conf": 85}]),
    ]:
        with patch("parser.visual.words", return_value=alternative):
            assert retry_sparse_layout(None, noisy) == expected
    with patch("parser.visual.words", side_effect=ValueError("timeout")):
        assert retry_sparse_layout(None, noisy) == noisy


def image():
    korean_word_boxes()
    sparse_layout_keeps_readable_text()
    with TemporaryDirectory() as d:
        p=Path(d)/'small.png'
        img=Image.new('L',(420,75),'white')
        font=ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',40)
        ImageDraw.Draw(img).text((5,4),'자료 검색 TEST 72',font=font,fill=0)
        img.resize((140,25),Image.Resampling.LANCZOS).save(p)
        blocks=extract(p)['blocks']
        assert ''.join(''.join(b['text'].split()) for b in blocks)=='자료검색TEST72',blocks
        for b in blocks:
            x,y,w,h=b['anchor']['bbox']
            assert 0<=x<x+w<=141 and 0<=y<y+h<=26
    for i in range(3):
        weak=extract(root/f'edges/low-{i}.png')
        assert weak['status']=='partial' and any('36×6' in reason for reason in weak['omissions'])
        mixed=extract(root/f'edges/mixed-{i}.pdf')['blocks']
        assert sum(f'END-{i}' in b['text'] for b in mixed)==1
        assert any(f'GY-EDGE-{i}' in b['text'] and b['anchor']['page']==1 for b in mixed)
    print('Readable Korean and English OCR, original coordinates, 3 limits, 3 mixed PDF passes')
if __name__=='__main__':
    (doc if sys.argv[1]=='doc' else image)()
