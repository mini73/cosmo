"""Serve the pinned local encoder only on the isolated Compose network."""
import json
from http.server import BaseHTTPRequestHandler,HTTPServer
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

tokenizer=Tokenizer.from_file("/model/tokenizer.json")
tokenizer.enable_truncation(max_length=128)
tokenizer.enable_padding()
options=ort.SessionOptions()
options.intra_op_num_threads=2
model=ort.InferenceSession("/model/onnx/model_quantized.onnx",sess_options=options,providers=["CPUExecutionProvider"])

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        try:
            length=int(self.headers.get("Content-Length",0))
            if self.path!="/encode" or not 0<length<=1_000_000: raise ValueError()
            texts=json.loads(self.rfile.read(length))
            if not isinstance(texts,list) or not 1<=len(texts)<=32 or not all(isinstance(t,str) and len(t)<=4096 for t in texts): raise ValueError()
            # Dynamic quantization uses batch statistics. Encode documents and queries identically.
            vectors=[]
            for text in texts:
                t=tokenizer.encode(text)
                values={"input_ids":[t.ids],"attention_mask":[t.attention_mask],"token_type_ids":[t.type_ids]}
                hidden=model.run(None,{i.name:np.asarray(values[i.name],dtype=np.int64) for i in model.get_inputs()})[0]
                mask=np.asarray(values["attention_mask"])[:,:,None]
                vector=(hidden*mask).sum(1)[0]/mask.sum()
                vectors.append((vector/np.linalg.norm(vector)).tolist())
            raw=json.dumps(vectors,allow_nan=False).encode()
            self.send_response(200);self.end_headers();self.wfile.write(raw)
        except (ValueError,TypeError): self.send_error(400)

HTTPServer(("0.0.0.0",8060),Handler).serve_forever()
