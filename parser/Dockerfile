FROM gyeol-local-hwp:g0 AS java
USER root
COPY parser/ReadHwp.java /probe/
RUN javac -cp '/probe/*' /probe/ReadHwp.java
FROM gyeol-local-parser:g0
USER root
COPY --from=java /opt/java/openjdk /opt/java/openjdk
COPY --from=java /probe/hwplib.jar /probe/ReadHwp.class /opt/hwp/
ENV PATH="/opt/java/openjdk/bin:${PATH}"
COPY parser /srv/parser
COPY app/links.py /srv/app/links.py
RUN mkdir -p /ipc && chown 65534:65534 /ipc
USER 65534:65534
WORKDIR /srv
ENTRYPOINT ["python3","-m","parser.server"]
