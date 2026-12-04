#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { Command } from "commander";
import prompts from "prompts";
import { detect, findServices, type Service } from "./detect/index.js";
import { generateDockerfile } from "./generate/dockerfile.js";
import { generateDockerignore } from "./generate/dockerignore.js";
import { generateCompose, inferServices, type ComposeApp } from "./generate/compose.js";
import type { GenerateOptions, ProjectInfo } from "./types.js";

const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

interface Opts {
  dryRun?: boolean;
  force?: boolean;
  port?: string;
  compose: boolean;
  yes?: boolean;
  healthcheck?: string | boolean;
  build?: boolean;
  tag?: string;
}

const program = new Command();
program
  .name("dockerly")
  .version(version)
  .description("Detect your project's stack and generate Docker files")
  .argument("[dir]", "project directory", ".")
  .option("--dry-run", "print generated files instead of writing them")
  .option("-f, --force", "overwrite existing files")
  .option("-p, --port <n>", "container port to expose (single project only)")
  .option("--no-compose", "skip docker-compose.yml")
  .option("--healthcheck [path]", "add a Docker HEALTHCHECK hitting this HTTP path (default /)")
  .option("-b, --build", "run docker build (or docker compose build) after generating")
  .option("-t, --tag <name>", "image tag used with --build")
  .option("-y, --yes", "accept detected settings without prompting")
  .action(run);

async function run(dirArg: string, opts: Opts) {
  const root = path.resolve(dirArg);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) fail(`Not a directory: ${root}`);

  const gen: GenerateOptions = {
    healthcheck:
      typeof opts.healthcheck === "string" ? opts.healthcheck : opts.healthcheck ? "/" : undefined,
  };

  const info = detect(root);
  let services: Service[];
  if (info && !info.weak) {
    services = [{ name: appName(root), rel: ".", dir: root, info }];
  } else {
    services = findServices(root);
    if (!services.length) {
      if (!info) fail("Could not detect a supported project (Node.js, Python, Go, Java).");
      info.warnings.push("Couldn't find how to start this project; check the CMD in the Dockerfile.");
      services = [{ name: appName(root), rel: ".", dir: root, info }];
    }
  }
  const multi = services.length > 1 || services[0].rel !== ".";

  if (opts.port) {
    if (multi) fail("--port only works for a single project.");
    const n = Number(opts.port);
    if (!Number.isInteger(n) || n < 1 || n > 65535) fail(`Invalid port: ${opts.port}`);
    services[0].info.port = n;
  }

  if (multi) console.log(`Found ${services.length} services:`);
  for (const s of services) printSummary(s, multi);

  if (!multi && !opts.yes && !opts.port && !opts.dryRun && process.stdin.isTTY) {
    const res = await prompts(
      { type: "number", name: "port", message: "Container port", initial: services[0].info.port },
      { onCancel: () => process.exit(130) },
    );
    if (res.port) services[0].info.port = res.port;
  }

  // Build the full set of files: path relative to root -> content
  const files = new Map<string, string>();
  for (const s of services) {
    files.set(join(s.rel, "Dockerfile"), generateDockerfile(s.info, gen));
    files.set(join(s.rel, ".dockerignore"), generateDockerignore(s.info));
  }
  const composeApps: ComposeApp[] = services.map((s) => ({
    name: s.name,
    context: s.rel === "." ? "." : `./${s.rel}`,
    info: s.info,
    envFile: envFileFor(root, s.rel),
  }));
  if (opts.compose) files.set("docker-compose.yml", generateCompose(composeApps));

  for (const a of composeApps) {
    const dir = path.join(root, a.context);
    if (!fs.existsSync(path.join(dir, ".env")) && fs.existsSync(path.join(dir, ".env.example"))) {
      console.log(`  hint: copy ${join(a.context, ".env.example")} to .env before running compose`);
    }
  }

  if (opts.dryRun) {
    for (const [name, content] of files) console.log(`\n# ---- ${name} ----\n${content}`);
    return;
  }

  const existing = [...files.keys()].filter((f) => fs.existsSync(path.join(root, f)));
  if (existing.length && !opts.force) {
    fail(`Already exists: ${existing.join(", ")}. Use --force to overwrite.`);
  }
  for (const [name, content] of files) {
    fs.writeFileSync(path.join(root, name), content);
    console.log(`  wrote ${name}`);
  }

  if (opts.build) {
    const args = multi
      ? ["compose", "-f", path.join(root, "docker-compose.yml"), "build"]
      : ["build", "-t", opts.tag ?? services[0].name, root];
    if (multi && !opts.compose) fail("--build with multiple services needs docker-compose.yml.");
    console.log(`\n$ docker ${args.join(" ")}`);
    const r = spawnSync("docker", args, { stdio: "inherit" });
    if (r.error) fail(`Could not run docker: ${r.error.message}`);
    if (r.status !== 0) process.exit(r.status ?? 1);
  } else {
    console.log(
      "\nNext: " +
        (opts.compose ? "docker compose up --build" : `docker build -t ${services[0].name} .`),
    );
  }
}

function printSummary(s: Service, multi: boolean) {
  const i: ProjectInfo = s.info;
  const pad = multi ? "    " : "  ";
  const what = `${i.language}${i.framework ? ` (${i.framework})` : ""} ${i.version}`;
  console.log(multi ? `  ${s.rel}: ${what}` : `Detected: ${what}`);
  console.log(`${pad}port:  ${i.port}`);
  console.log(`${pad}start: ${i.startCmd.join(" ")}`);
  const infra = inferServices(i);
  if (infra.length) console.log(`${pad}services: ${infra.join(", ")}`);
  for (const w of i.warnings) console.log(`${pad}note: ${w}`);
}

function envFileFor(root: string, rel: string): string | undefined {
  const dir = path.join(root, rel);
  if (fs.existsSync(path.join(dir, ".env")) || fs.existsSync(path.join(dir, ".env.example"))) {
    return rel === "." ? ".env" : `./${rel}/.env`;
  }
  return undefined;
}

function appName(dir: string): string {
  const pkgName = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).name as string;
    } catch {
      return undefined;
    }
  })();
  const raw = (pkgName ?? path.basename(dir)).replace(/^@[^/]+\//, "");
  return raw.toLowerCase().replace(/[^a-z0-9_.-]/g, "-").replace(/^[^a-z0-9]+/, "") || "app";
}

function join(...p: string[]): string {
  return path.posix.join(...p);
}

function fail(msg: string): never {
  console.error(`error: ${msg}`);
  process.exit(1);
}

program.parseAsync();
