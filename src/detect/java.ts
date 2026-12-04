import { exists, findFirst, read } from "../utils/fs.js";
import type { ProjectInfo } from "../types.js";

const DEFAULT_JAVA = "21";

export function detectJava(dir: string): ProjectInfo | undefined {
  const pom = read(dir, "pom.xml");
  const gradleFile = findFirst(dir, ["build.gradle.kts", "build.gradle"]);
  const gradle = gradleFile ? read(dir, gradleFile) : undefined;
  if (pom === undefined && gradle === undefined) return undefined;

  const text = pom ?? gradle ?? "";
  const buildTool = pom !== undefined ? "maven" : "gradle";
  const warnings: string[] = [];

  let framework: string | undefined;
  if (/spring-boot|org\.springframework\.boot/.test(text)) framework = "spring-boot";
  else if (/io\.quarkus/.test(text)) framework = "quarkus";
  else if (/io\.micronaut/.test(text)) framework = "micronaut";
  else {
    warnings.push(
      "No Spring Boot/Quarkus/Micronaut found; the build must produce an executable (fat) jar.",
    );
  }
  if (framework === "quarkus" && buildTool === "gradle") {
    warnings.push("Quarkus + Gradle: expecting build/quarkus-app.");
  }
  if (pom && /<modules>/.test(pom)) {
    warnings.push("Multi-module Maven build; the first runnable jar found under target/ is used.");
  }

  const deps =
    buildTool === "maven"
      ? Array.from(text.matchAll(/<artifactId>\s*([\w.-]+)\s*<\/artifactId>/g)).map((m) => m[1])
      : Array.from(text.matchAll(/["'][\w.-]+:([\w.-]+)(?::[^"']*)?["']/g)).map((m) => m[1]);

  const startCmd =
    framework === "quarkus"
      ? ["java", "-jar", "/app/quarkus-app/quarkus-run.jar"]
      : ["java", "-jar", "/app/app.jar"];

  return {
    language: "java",
    framework,
    version: javaVersion(text),
    port: 8080,
    startCmd,
    buildTool,
    wrapper: exists(dir, buildTool === "maven" ? "mvnw" : "gradlew"),
    deps,
    warnings,
  };
}

function javaVersion(text: string): string {
  const m =
    text.match(/<java\.version>\s*([\d.]+)/) ??
    text.match(/<maven\.compiler\.(?:release|target|source)>\s*([\d.]+)/) ??
    text.match(/<release>\s*([\d.]+)\s*<\/release>/) ??
    text.match(/JavaLanguageVersion\.of\(\s*(\d+)/) ??
    text.match(/(?:source|target)Compatibility\s*=\s*(?:JavaVersion\.VERSION_)?['"]?([\d._]+)/);
  if (!m) return DEFAULT_JAVA;
  const v = m[1].replace(/_/g, ".");
  return v.startsWith("1.") ? v.split(".")[1] : v.split(".")[0];
}
