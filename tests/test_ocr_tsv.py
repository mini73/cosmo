import unittest
from unittest.mock import patch

class OcrTsv(unittest.TestCase):
    def test_quote_is_a_word_not_a_multiline_field(self):
        from parser.visual import words
        raw = 'level\ttext\n5\t"\n5\t신청\n5\t9/2\n'.encode()
        with patch("parser.visual.command", return_value=raw):
            self.assertEqual([r["text"] for r in words("unused")], ['"', '신청', '9/2'])

    def test_independent_grid_keeps_merged_rows(self):
        from PIL import Image, ImageDraw
        from parser.ruled_image import cells
        canvas = Image.new("L", (300, 200), 255)
        draw = ImageDraw.Draw(canvas)
        for x in (10, 75, 150, 285):
            draw.line((x, 12, x, 185), fill=0)
        for y, left in ((12,10),(42,10),(80,75),(115,10),(150,10),(185,10)):
            draw.line((left,y,285,y), fill=0)
        layout = {(r,c): span for r,c,span,_ in cells(canvas)}
        self.assertEqual(layout.get((2,1)), 2)
        self.assertNotIn((3,1), layout)
        self.assertEqual(layout.get((3,3)), 1)
        self.assertEqual(cells(Image.new("L",canvas.size,255)), [])
