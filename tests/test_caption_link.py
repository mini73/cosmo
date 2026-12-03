import unittest
from app.links import caption_extension, caption_snapshot

class CaptionLinkTest(unittest.TestCase):
    def test_web_caption(self):
        self.assertEqual(caption_extension("https://example.invalid/sub.VTT?lang=ko"),"vtt")
        self.assertEqual(caption_extension("https://example.invalid/video?next=a.srt"),"")
        cues=caption_snapshot("WEBVTT\n\n00:01.200 --> 00:02.450\n원문\n")
        self.assertEqual(cues,["00:01.200 --> 00:02.450\n원문"])
        with self.assertRaises(ValueError):caption_snapshot("<html>denied</html>")
