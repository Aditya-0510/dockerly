#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { Command } from "commander";
import prompts from "prompts";
import { detect } from "./detect/index.js";
import { generateDockerfile } from "./generate/dockerfile.js";
import { generateDockerignore } from "./generate/dockerignore.js";
import { generateCompose, inferServices } from "./generate/compose.js";

interface Opts {
  dryRun?: boolean;
  force?: boolean;
  port?: string;
  compose: boolean;
  yes?: boolean;
}

const program = new Command();
program
  .name("dockerize")
  .description("Detect your project's stack and generate Docker files")
  .argument("[dir]", "project directory", ".")
  .option("--dry-run", "print generated files instead of writing them")
  .option("-f, --force", "overwrite existing files")
  .option("-p, --port <n>", "container port to expose")
  .option("--no-compose", "skip docker-compose.yml")
  .option("-y, --yes", "accept detected settings without prompting")
  .action(async (dirArg: string, opts: Opts) => {
    const dir = path.resolve(dirArg);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      fail(`Not a directory: ${dir}`);
    }

    const info = detect(dir);
    if (!info) {
      fail("Could not detect a supported project (Node.js, Python, Go).");
    }

    if (opts.port) {
      const n = Number(opts.port);
      if (!Number.isInteger(n) || n < 1 || n > 65535) fail(`Invalid port: ${opts.port}`);
      info.port = n;
    }

    const services = inferServices(info);
    console.log(
      `Detected: ${info.language}${info.framework ? ` (${info.framework})` : ""} ${info.version}` +
        `\n  port:    ${info.port}\n  start:   ${info.startCmd.join(" ")}` +
        (services.length ? `\n  services: ${services.join(", ")}` : ""),
    );

    if (!opts.yes && !opts.port && !opts.dryRun && process.stdin.isTTY) {
      const res = await prompts(
        {
          type: "number",
          name: "port",
          message: "Container port",
          initial: info.port,
        },
        { onCancel: () => process.exit(130) },
      );
      if (res.port) info.port = res.port;
    }

    const files: Record<string, string> = {
      Dockerfile: generateDockerfile(info),
      ".dockerignore": generateDockerignore(info),
    };
    if (opts.compose) files["docker-compose.yml"] = generateCompose(info);

    if (opts.dryRun) {
      for (const [name, content] of Object.entries(files)) {
        console.log(`\n# ---- ${name} ----\n${content}`);
      }
      return;
    }

    const existing = Object.keys(files).filter((f) => fs.existsSync(path.join(dir, f)));
    if (existing.length && !opts.force) {
      fail(`Already exists: ${existing.join(", ")}. Use --force to overwrite.`);
    }
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), content);
      console.log(`  wrote ${name}`);
    }
    console.log("\nNext: docker build -t myapp . " + (opts.compose ? "or: docker compose up --build" : ""));
  });

function fail(msg: string): never {
  console.error(`error: ${msg}`);
  process.exit(1);
}

program.parseAsync();
