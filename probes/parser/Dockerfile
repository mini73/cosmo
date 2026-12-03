FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice-writer libreoffice-impress libreoffice-calc poppler-utils tesseract-ocr tesseract-ocr-kor python3-olefile python3-pil libheif-examples fonts-noto-cjk python3-lxml && rm -rf /var/lib/apt/lists/*
USER 65534:65534
ENV HOME=/tmp
WORKDIR /tmp
