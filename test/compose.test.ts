import { describe, expect, it } from "vitest";
import { generateCompose, inferServices } from "../src/generate/compose.js";
import { detect, findServices } from "../src/detect/index.js";
import { detectFiles, fixture, project } from "./helpers.js";

describe("compose services", () => {
  it("infers infra from node deps with healthchecks", () => {
    const info = detectFiles({
      "package.json": { scripts: { start: "node a.js" }, dependencies: { pg: "8", ioredis: "5", amqplib: "0.10" } },
    });
    expect(inferServices(info)).toEqual(["postgres", "redis", "rabbitmq"]);
    const c = generateCompose([{ name: "app", context: ".", info }]);
    expect(c).toContain("DATABASE_URL: postgresql://app:app@postgres:5432/app");
    expect(c).toContain("condition: service_healthy");
    expect(c).toContain("pg_isready");
    expect(c).toContain("volumes:\n  postgres-data:");
  });

  it("uses Spring env vars for java", () => {
    const info = detectFiles({
      "pom.xml":
        "<project><artifactId>spring-boot-starter-web</artifactId><artifactId>postgresql</artifactId><artifactId>spring-boot-starter-data-redis</artifactId></project>",
    });
    const c = generateCompose([{ name: "app", context: ".", info }]);
    expect(c).toContain("SPRING_DATASOURCE_URL: jdbc:postgresql://postgres:5432/app");
    expect(c).toContain("SPRING_DATA_REDIS_HOST: redis");
  });

  it("detects python and go clients", () => {
    expect(inferServices(detectFiles({ "requirements.txt": "pymongo\nmysqlclient\n", "main.py": "" }))).toEqual(["mysql", "mongo"]);
    expect(
      inferServices(detectFiles({ "go.mod": "module x\nrequire github.com/redis/go-redis/v9 v9.5.0\n", "main.go": "" })),
    ).toEqual(["redis"]);
  });

  it("adds an optional env_file", () => {
    const info = detectFiles({ "package.json": { scripts: { start: "node a.js" } } });
    expect(generateCompose([{ name: "app", context: ".", info, envFile: ".env" }])).toContain(
      "env_file:\n      - path: .env\n        required: false",
    );
  });

  it("maps static sites to host port 8080 and avoids port clashes", () => {
    const a = detectFiles({ "package.json": { scripts: { start: "node a.js" } } });
    const b = detectFiles({ "package.json": { scripts: { start: "node b.js" } } });
    const c = generateCompose([
      { name: "a", context: "./a", info: a },
      { name: "b", context: "./b", info: b },
    ]);
    expect(c).toContain('"3000:3000"');
    expect(c).toContain('"3001:3000"');
  });

  it("renames apps that clash with infra service names", () => {
    const info = detectFiles({ "package.json": { scripts: { start: "node a.js" }, dependencies: { redis: "4" } } });
    const c = generateCompose([{ name: "redis", context: ".", info }]);
    expect(c).toContain("  redis-app:");
  });
});

describe("multi-service repos", () => {
  it("finds runnable services in apps/* and skips libraries", () => {
    const root = project({
      "package.json": { private: true, workspaces: ["apps/*", "packages/*"] },
      "apps/api/package.json": { scripts: { start: "node index.js" } },
      "apps/web/package.json": { scripts: { build: "vite build" }, devDependencies: { vite: "6" } },
      "packages/utils/package.json": { name: "utils" },
      "worker/go.mod": "module w\n",
      "worker/main.go": "",
    });
    expect(detect(root)?.weak).toBe(true);
    expect(findServices(root).map((s) => s.rel)).toEqual(["apps/api", "apps/web", "worker"]);
  });

  it("works on the monorepo fixture", () => {
    const services = findServices(fixture("monorepo"));
    expect(services.map((s) => [s.name, s.info.port])).toEqual([
      ["api", 4000],
      ["web", 80],
    ]);
  });
});

it("returns undefined for unknown projects", () => {
  expect(detect(project({ "README.md": "" }))).toBeUndefined();
});

it("prefers a runnable python app over a tooling-only package.json", () => {
  const info = detectFiles({
    "package.json": { devDependencies: { tailwindcss: "3" }, scripts: { css: "tailwindcss" } },
    "requirements.txt": "django\n",
    "manage.py": "",
  });
  expect(info.language).toBe("python");
});
