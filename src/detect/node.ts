import { exists, findFirst, read, readJson } from "../utils/fs.js";
import { guessPort } from "../utils/port.js";
import type { NodeKind, NodePM, ProjectInfo } from "../types.js";

const DEFAULT_NODE = 24;
const ENTRY_FILES = [
  "server.js",
  "index.js",
  "app.js",
  "main.js",
  "server.mjs",
  "index.mjs",
  "src/server.js",
  "src/index.js",
  "src/app.js",
  "src/main.js",
];
const SOURCE_FILES = [...ENTRY_FILES, "src/index.ts", "src/main.ts", "src/server.ts", "src/app.ts"];

export function detectNode(dir: string): ProjectInfo | undefined {
  const pkg = readJson(dir, "package.json");
  if (!pkg) return undefined;

  const prodDeps: Record<string, string> = pkg.dependencies ?? {};
  const devDeps: Record<string, string> = pkg.devDependencies ?? {};
  const deps = { ...devDeps, ...prodDeps };
  const has = (n: string) => n in deps;
  const scripts: Record<string, string> = pkg.scripts ?? {};
  const warnings: string[] = [];

  const pm = detectPM(dir, pkg, warnings);

  let framework: string | undefined;
  let kind: NodeKind = "app";
  let port = 3000;
  let startCmd: string[] | undefined;
  let staticDir: string | undefined;
  let env: Record<string, string> | undefined;

  if (has("next")) {
    framework = "next";
    const cfg = findFirst(dir, ["next.config.js", "next.config.mjs", "next.config.ts", "next.config.cjs"]);
    if (cfg && /output\s*:\s*["'`]standalone["'`]/.test(read(dir, cfg) ?? "")) {
      kind = "next-standalone";
      startCmd = ["node", "server.js"];
      env = { HOSTNAME: "0.0.0.0", NEXT_TELEMETRY_DISABLED: "1" };
    } else {
      startCmd = scripts.start ? undefined : ["node_modules/.bin/next", "start"];
      env = { NEXT_TELEMETRY_DISABLED: "1" };
      warnings.push(
        `Set output: "standalone" in next.config to get a much smaller image.`,
      );
    }
  } else if (has("nuxt")) {
    framework = "nuxt";
    kind = "nuxt";
    startCmd = ["node", ".output/server/index.mjs"];
    env = { HOST: "0.0.0.0", NITRO_HOST: "0.0.0.0" };
  } else if (has("@sveltejs/kit")) {
    framework = "sveltekit";
    if (has("@sveltejs/adapter-static")) {
      kind = "static";
      staticDir = "build";
      port = 80;
    } else {
      kind = "sveltekit-node";
      startCmd = ["node", "build"];
      env = { HOST: "0.0.0.0" };
      if (!has("@sveltejs/adapter-node")) {
        warnings.push(
          "SvelteKit needs @sveltejs/adapter-node to run in Docker: npm i -D @sveltejs/adapter-node and set it in svelte.config.js.",
        );
      }
    }
  } else if (has("astro")) {
    framework = "astro";
    if (has("@astrojs/node")) {
      kind = "astro-node";
      port = 4321;
      startCmd = ["node", "./dist/server/entry.mjs"];
      env = { HOST: "0.0.0.0" };
    } else {
      kind = "static";
      staticDir = "dist";
      port = 80;
    }
  } else if (has("@remix-run/node") || has("@remix-run/serve")) {
    framework = "remix";
  } else if (has("@react-router/serve") || has("@react-router/node")) {
    framework = "react-router";
  } else if (has("@nestjs/core")) {
    framework = "nest";
    if (scripts["start:prod"]) startCmd = ["npm", "run", "start:prod"];
    else if (!scripts.start) startCmd = ["node", "dist/main"];
  } else if (has("@angular/core")) {
    framework = "angular";
    kind = "static";
    port = 80;
    staticDir = angularOutDir(dir);
    if (has("@angular/ssr")) warnings.push("Angular SSR detected; generating a static (CSR) image.");
  } else if (has("react-scripts")) {
    framework = "create-react-app";
    kind = "static";
    staticDir = "build";
    port = 80;
  } else if (has("express")) framework = "express";
  else if (has("fastify")) framework = "fastify";
  else if (has("koa")) framework = "koa";
  else if (has("@hapi/hapi")) framework = "hapi";
  else if (has("hono")) framework = "hono";
  else if (has("vite") && !scripts.start) {
    framework = "vite";
    kind = "static";
    staticDir = "dist";
    port = 80;
  }

  // Generic start command
  const entry = typeof pkg.main === "string" && exists(dir, pkg.main) ? pkg.main : findFirst(dir, ENTRY_FILES);
  if (!startCmd && kind === "app") {
    if (scripts.start) startCmd = scriptToCmd(scripts.start) ?? ["npm", "start"];
    else if (entry) startCmd = ["node", entry];
  }

  const weak = kind === "app" && !startCmd;
  if (kind === "static") startCmd = ["nginx", "-g", "daemon off;"];

  // Port: look at the server source for a default port
  if (kind === "app" && framework !== "next") {
    const src = findFirst(dir, entry ? [entry, ...SOURCE_FILES] : SOURCE_FILES);
    const p = src ? guessPort(read(dir, src) ?? "") : undefined;
    if (p) port = p;
  }

  // Can dev dependencies be dropped from the runtime image?
  let prune = kind === "app" || kind === "sveltekit-node" || kind === "astro-node";
  if (prune && scripts.start) {
    const bin = firstBinary(scripts.start);
    if (bin && bin in devDeps) {
      prune = false;
      warnings.push(
        `Start script uses "${bin}" from devDependencies; keeping dev dependencies in the image (move it to dependencies to slim it down).`,
      );
    }
    if (/\b(nodemon|ts-node-dev|--watch)\b/.test(scripts.start)) {
      warnings.push(`Start script looks like a dev command ("${scripts.start}"); consider a production start script.`);
    }
  }
  if (pm === "yarn-berry" && prune) prune = false;

  if (exists(dir, "pnpm-workspace.yaml") || pkg.workspaces) {
    warnings.push("This is a workspace root; packages are dockerized individually.");
  }

  return {
    language: "node",
    framework,
    version: nodeVersion(dir, pkg),
    pm,
    nodeKind: kind,
    port,
    startCmd: startCmd ?? ["npm", "start"],
    buildCmd: scripts.build ? `npm run build` : undefined,
    staticDir,
    prune,
    env,
    weak,
    deps: Object.keys(deps),
    warnings,
  };
}

function detectPM(dir: string, pkg: any, warnings: string[]): NodePM {
  if (exists(dir, "pnpm-lock.yaml")) return "pnpm";
  if (exists(dir, "yarn.lock")) return exists(dir, ".yarnrc.yml") ? "yarn-berry" : "yarn";
  if (exists(dir, "bun.lockb") || exists(dir, "bun.lock")) {
    warnings.push("Bun lockfile found; Bun isn't supported yet, using npm.");
  }
  const field: string = pkg.packageManager ?? "";
  if (field.startsWith("pnpm")) return "pnpm";
  if (field.startsWith("yarn@1")) return "yarn";
  if (field.startsWith("yarn")) return "yarn-berry";
  return "npm";
}

function nodeVersion(dir: string, pkg: any): string {
  const pinned = (read(dir, ".nvmrc") ?? read(dir, ".node-version") ?? "").trim().replace(/^v/, "");
  const m = pinned.match(/^(\d+)/);
  if (m) return m[1];
  const engines: string = pkg.engines?.node ?? "";
  const e = engines.match(/(\d+)/);
  if (!e) return String(DEFAULT_NODE);
  const n = Number(e[1]);
  // Open-ended ranges (">=18") get the current LTS; exact/caret ranges keep their major.
  return /^\s*>=?/.test(engines) ? String(Math.max(n, DEFAULT_NODE)) : String(n);
}

/** Turn `node dist/server.js` into exec form so signals reach node directly. */
function scriptToCmd(script: string): string[] | undefined {
  if (/[&|;<>$`]/.test(script)) return undefined;
  const parts = script.trim().split(/\s+/);
  return parts[0] === "node" ? parts : undefined;
}

function firstBinary(script: string): string | undefined {
  return script
    .trim()
    .split(/\s+/)
    .filter((t) => !/^\w+=/.test(t) && t !== "cross-env")[0];
}

function angularOutDir(dir: string): string {
  const cfg = readJson(dir, "angular.json");
  const project: any = cfg && Object.values(cfg.projects ?? {})[0];
  const build = project?.architect?.build;
  const out = build?.options?.outputPath;
  const base = typeof out === "string" ? out : out?.base ?? "dist";
  return /:application$/.test(build?.builder ?? "") && typeof out === "string" ? `${base}/browser` : base;
}
