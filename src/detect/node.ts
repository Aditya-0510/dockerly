import { exists, read, readJson } from "../utils/fs.js";
import type { ProjectInfo } from "../types.js";

export function detectNode(dir: string): ProjectInfo | undefined {
  const pkg = readJson(dir, "package.json");
  if (!pkg) return undefined;

  const deps: Record<string, string> = { ...pkg.dependencies, ...pkg.devDependencies };
  const has = (n: string) => n in deps;

  const pm = exists(dir, "pnpm-lock.yaml")
    ? "pnpm"
    : exists(dir, "yarn.lock")
      ? "yarn"
      : "npm";

  let framework: string | undefined;
  let port = 3000;
  if (has("next")) framework = "next";
  else if (has("@nestjs/core")) framework = "nest";
  else if (has("express")) framework = "express";
  else if (has("fastify")) framework = "fastify";
  else if (has("vite")) {
    framework = "vite";
    port = 80;
  }

  const scripts = pkg.scripts ?? {};
  const run = (s: string) => (pm === "npm" ? ["npm", "run", s] : [pm, s]);
  let startCmd: string[];
  if (scripts.start) startCmd = pm === "npm" ? ["npm", "start"] : [pm, "start"];
  else if (pkg.main) startCmd = ["node", pkg.main];
  else if (exists(dir, "index.js")) startCmd = ["node", "index.js"];
  else if (exists(dir, "server.js")) startCmd = ["node", "server.js"];
  else startCmd = run("start");

  const buildCmd = scripts.build ? run("build").join(" ") : undefined;

  const engines: string | undefined = pkg.engines?.node;
  const nvmrc = read(dir, ".nvmrc")?.trim();
  const m = (nvmrc ?? engines ?? "").match(/(\d{2})/);
  const version = m ? m[1] : "20";

  return {
    language: "node",
    framework,
    version,
    pm,
    port,
    startCmd,
    buildCmd,
    deps: Object.keys(deps),
  };
}
