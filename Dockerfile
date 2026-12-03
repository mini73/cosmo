FROM python:3.12-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64
RUN pip install --no-cache-dir Flask==3.1.2 'psycopg[binary]==3.2.12' gunicorn==23.0.0 PyJWT[crypto]==2.10.1 && mkdir /registration /state /checkpoint && chown 65534:65534 /registration /state /checkpoint
WORKDIR /srv
COPY app /srv/app
USER 65534:65534
