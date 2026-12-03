import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { detect } from "../src/detect/index.js";
import { generateDockerfile } from "../src/generate/dockerfile.js";
import { generateCompose } from "../src/generate/compose.js";

function project(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dockerize-"));
  for (const [n, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true });
    fs.writeFileSync(path.join(dir, n), c);
  }
  return dir;
}

describe("node", () => {
  const dir = project({
    "package.json": JSON.stringify({
      scripts: { start: "node index.js", build: "tsc" },
      dependencies: { express: "4", pg: "8", ioredis: "5" },
      engines: { node: ">=18" },
    }),
    "yarn.lock": "",
  });
  const info = detect(dir)!;
  it("detects stack", () => {
    expect(info).toMatchObject({ language: "node", framework: "express", pm: "yarn", version: "18" });
  });
  it("generates dockerfile", () => {
    const d = generateDockerfile(info);
    expect(d).toContain("FROM node:18-alpine");
    expect(d).toContain("yarn install --frozen-lockfile");
    expect(d).toContain('CMD ["yarn","start"]');
  });
  it("infers compose services", () => {
    const c = generateCompose(info);
    expect(c).toContain("postgres:");
    expect(c).toContain("redis:");
  });
});

describe("python", () => {
  it("detects fastapi", () => {
    const info = detect(project({ "requirements.txt": "fastapi\nuvicorn\npsycopg2-binary\n", "main.py": "" }))!;
    expect(info.framework).toBe("fastapi");
    expect(generateDockerfile(info)).toContain("uvicorn");
    expect(generateCompose(info)).toContain("postgres:");
  });
});

describe("go", () => {
  it("builds multi-stage", () => {
    const info = detect(project({ "go.mod": "module x\n\ngo 1.22\n", "main.go": "" }))!;
    const d = generateDockerfile(info);
    expect(d).toContain("FROM golang:1.22-alpine AS build");
    expect(d).toContain("FROM alpine");
  });
});

it("returns undefined for unknown projects", () => {
  expect(detect(project({ "README.md": "" }))).toBeUndefined();
});
