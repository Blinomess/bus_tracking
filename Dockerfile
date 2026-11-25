FROM maven:3.9.11-eclipse-temurin-21 AS build
WORKDIR /app
COPY pom.xml .
COPY src src
COPY data data
RUN mvn -B package

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /app/target/bustracking-1.0.0.jar /app/app.jar
ENTRYPOINT ["java","-jar","/app/app.jar"]
