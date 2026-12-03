import runpy
import subprocess
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

transcribe=runpy.run_path(str(Path(__file__).resolve().parents[1]/"transcribe-local.py"))["transcribe"]


class TranscriptionTest(unittest.TestCase):
    def test_local_only_and_exclusive_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            audio=Path(tmp,"test.wav")
            model=Path(tmp,"model.bin")
            model.touch()
            with wave.open(str(audio),"wb") as f:
                f.setparams((1,2,16000,0,"NONE",""))
                f.writeframes(b"\0\0"*1600)
            out=Path(tmp,"caption.srt")
            with patch("subprocess.run", return_value=subprocess.CompletedProcess([],0,b"1\n00:00:00,000 --> 00:00:00,100\ntest")) as command:
                transcribe(audio,model,out,"en")
                args=command.call_args.args[0]
                self.assertEqual(args[args.index("--network")+1],"none")
                self.assertEqual(args[args.index("--pull")+1],"never")
                with self.assertRaises(ValueError):transcribe(audio,model,out,"en")
                self.assertEqual(command.call_count,1)
            self.assertIn(b"test",out.read_bytes())
