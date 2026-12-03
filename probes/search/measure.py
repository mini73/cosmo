import json
import time
import resource
import numpy as np
from tokenizers import Tokenizer
from onnxruntime import InferenceSession
texts = ["회의 비용 정산 절차", "영수증으로 출장비를 돌려받는 방법", "무선 WPA2 암호 설정", "출장비 정산", "WPA2 설정법"]
tokenizer = Tokenizer.from_file("/model/tokenizer.json")
tokenizer.enable_padding()
tokens = tokenizer.encode_batch(texts)
values = {"input_ids":[t.ids for t in tokens], "attention_mask":[t.attention_mask for t in tokens],
          "token_type_ids":[t.type_ids for t in tokens]}
model = InferenceSession("/model/onnx/model_quantized.onnx",providers=["CPUExecutionProvider"])
start = time.monotonic()
hidden = model.run(None,{i.name: np.asarray(values[i.name],dtype=np.int64) for i in model.get_inputs()})[0]
mask = np.asarray(values["attention_mask"])[:,:,None]
embedding = (hidden * mask).sum(1) / mask.sum(1)
embedding /= np.linalg.norm(embedding,axis=1,keepdims=True)
print(json.dumps({"scores":(embedding[3:] @ embedding[:3].T).tolist(),"seconds": time.monotonic()-start,
                  "max_rss_kib":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss}))
# Export only synthetic vectors for the independent pgvector operator comparison.
if __import__("sys").argv[1:] == ["--vectors"]:
    with open("/out/vectors.json","w") as stream:
        json.dump(embedding.tolist(),stream)
