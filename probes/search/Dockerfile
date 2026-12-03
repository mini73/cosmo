FROM python:3.12-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64
RUN pip install --no-cache-dir onnxruntime==1.23.2 tokenizers==0.21.4 huggingface-hub==0.35.3
RUN python -c "from huggingface_hub import snapshot_download; snapshot_download('Xenova/paraphrase-multilingual-MiniLM-L12-v2', revision='2c4055b12046f11709e9df2c122e59ffbdc2f900', allow_patterns=['tokenizer.json','onnx/model_quantized.onnx','README.md'], local_dir='/model')"
COPY measure.py /measure.py
USER 65534
ENTRYPOINT ["python", "/measure.py"]
