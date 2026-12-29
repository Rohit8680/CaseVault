# Stage 1: Build runnable fat JAR
FROM maven:3.9-eclipse-temurin-17 AS builder
WORKDIR /build
COPY pom.xml .
RUN mvn -B -q dependency:go-offline
COPY src ./src
RUN mvn -B clean package -DskipTests

# Stage 2: Minimal non-root runtime image
FROM eclipse-temurin:17-jre-alpine
WORKDIR /app

RUN addgroup -S casevault && adduser -S casevault -G casevault
COPY --from=builder /build/target/java-doc-engine-1.0.0.jar /app/app.jar
RUN chown casevault:casevault /app/app.jar

USER casevault
EXPOSE 8081

# Safe JVM flags for small container RAM (e.g., Render 512MB)
ENTRYPOINT ["java", "-XX:+UseContainerSupport", "-XX:MaxRAMPercentage=70.0", "-Djava.awt.headless=true", "-jar", "/app/app.jar"]
