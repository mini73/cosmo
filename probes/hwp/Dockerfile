FROM eclipse-temurin:21-jdk
WORKDIR /probe
RUN curl -fsSLo hwplib.jar https://repo.maven.apache.org/maven2/kr/dogfoot/hwplib/1.1.10/hwplib-1.1.10.jar && curl -fsSLo hwpxlib.jar https://repo.maven.apache.org/maven2/kr/dogfoot/hwpxlib/1.0.8/hwpxlib-1.0.8.jar
COPY Probe.java .
RUN curl -fsSLo Inserting_Table.java https://raw.githubusercontent.com/neolord0/hwplib/db5269ff723e88626403e3f2b7335ef77213b4f9/src/test/sample/Inserting_Table.java && javac -cp '*' -d . Inserting_Table.java
RUN javac -cp '.:*' Probe.java
USER 65534:65534
WORKDIR /tmp
ENTRYPOINT ["java","-cp","/probe:/probe/*","Probe"]
