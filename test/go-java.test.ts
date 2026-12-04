import { describe, expect, it } from "vitest";
import { generateDockerfile } from "../src/generate/dockerfile.js";
import { detectFiles } from "./helpers.js";

describe("go", () => {
  it("multi-stage static binary", () => {
    const info = detectFiles({ "go.mod": "module x\n\ngo 1.22.3\n", "main.go": 'http.ListenAndServe(":9090", nil)' });
    expect(info.port).toBe(9090);
    const d = generateDockerfile(info);
    expect(d).toContain("FROM golang:1.22-alpine AS build");
    expect(d).toContain("CGO_ENABLED=0 go build");
    expect(d).toContain("FROM alpine:3.20");
  });

  it("builds from cmd/<name> when there is no root main.go", () => {
    const info = detectFiles({ "go.mod": "module x\n\ngo 1.23\n", "cmd/api/main.go": "" });
    expect(info.goMain).toBe("./cmd/api");
  });

  it("parses single-line requires", () => {
    const info = detectFiles({ "go.mod": "module x\n\nrequire github.com/gin-gonic/gin v1.10.0\n", "main.go": "" });
    expect(info.framework).toBe("gin");
  });
});

describe("java", () => {
  const pom = (extra = "") => `<project>
  <parent><artifactId>spring-boot-starter-parent</artifactId></parent>
  <properties><java.version>17</java.version></properties>
  <dependencies>
    <dependency><artifactId>spring-boot-starter-web</artifactId></dependency>
    ${extra}
  </dependencies>
</project>`;

  it("maven spring boot", () => {
    const info = detectFiles({ "pom.xml": pom() });
    expect(info).toMatchObject({ language: "java", framework: "spring-boot", version: "17", buildTool: "maven" });
    const d = generateDockerfile(info);
    expect(d).toContain("FROM maven:3.9-eclipse-temurin-17 AS build");
    expect(d).toContain("mvn -B -q package -DskipTests");
    expect(d).toContain("FROM eclipse-temurin:17-jre-alpine");
    expect(d).toContain('CMD ["java","-jar","/app/app.jar"]');
  });

  it("gradle with wrapper uses bootJar and fixes line endings", () => {
    const info = detectFiles({
      "build.gradle.kts": 'plugins { id("org.springframework.boot") version "3.4.1" }\njava { toolchain { languageVersion = JavaLanguageVersion.of(21) } }',
      gradlew: "",
    });
    expect(info).toMatchObject({ buildTool: "gradle", wrapper: true, version: "21" });
    const d = generateDockerfile(info);
    expect(d).toContain("./gradlew bootJar");
    expect(d).toContain("sed -i 's/\\r$//' gradlew");
  });

  it("gradle without wrapper uses the gradle image", () => {
    const info = detectFiles({ "build.gradle": "sourceCompatibility = '1.8'\n" });
    expect(info.version).toBe("8");
    expect(generateDockerfile(info)).toContain("FROM gradle:jdk8 AS build");
  });

  it("quarkus runs quarkus-run.jar", () => {
    const info = detectFiles({ "pom.xml": "<project><groupId>io.quarkus</groupId></project>" });
    expect(info.startCmd).toEqual(["java", "-jar", "/app/quarkus-app/quarkus-run.jar"]);
    expect(generateDockerfile(info)).toContain("cp -r target/quarkus-app");
  });
});

describe("healthcheck", () => {
  it("uses wget on alpine images", () => {
    const info = detectFiles({ "go.mod": "module x\n", "main.go": "" });
    expect(generateDockerfile(info, { healthcheck: "/health" })).toContain(
      "CMD wget -qO- http://127.0.0.1:8080/health > /dev/null || exit 1",
    );
  });

  it("uses python on slim images", () => {
    const info = detectFiles({ "requirements.txt": "flask\n", "app.py": "" });
    expect(generateDockerfile(info, { healthcheck: "/" })).toContain("urllib.request.urlopen('http://127.0.0.1:5000/'");
  });

  it("is off by default", () => {
    const info = detectFiles({ "go.mod": "module x\n", "main.go": "" });
    expect(generateDockerfile(info)).not.toContain("HEALTHCHECK");
  });
});
