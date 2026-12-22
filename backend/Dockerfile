FROM eclipse-temurin:17.0.21.1_2-jdk-alpine-3.24 AS builder

WORKDIR /app
COPY gradlew build.gradle.kts settings.gradle.kts ./
COPY gradle/wrapper ./gradle/wrapper
COPY src ./src

RUN sed -i 's/\r$//' gradlew && sh ./gradlew bootJar --no-daemon

FROM eclipse-temurin:17.0.21.1_2-jre-alpine-3.24
RUN apk upgrade --no-cache
COPY RUNTIME-NOTICES.md /usr/share/doc/fitness/
RUN apk add --no-cache spdx-licenses-text \
    && (cd /usr/share/spdx/text && cp GPL-2.0-only.txt GPL-3.0-only.txt LGPL-*-only.txt \
        MPL-2.0.txt Apache-2.0.txt /usr/share/doc/fitness/) \
    && apk del --no-network spdx-licenses-text \
    && apk query --from installed --fields name,version,origin,license,commit,url --format json '*' \
       > /usr/share/doc/fitness/alpine.json

WORKDIR /app
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY --from=builder /app/build/libs/fitness-backend.jar app.jar
RUN mkdir -p /app/uploads && chown -R appuser:appgroup /app
USER appuser

EXPOSE 8080

ENV JAVA_OPTS="-Xms256m -Xmx1g -XX:+UseG1GC -XX:MaxGCPauseMillis=200"
ENTRYPOINT ["sh", "-c", "java $JAVA_OPTS --add-opens=java.base/java.io=ALL-UNNAMED -jar app.jar"]
