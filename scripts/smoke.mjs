#!/usr/bin/env node
// End-to-end smoke test: for each fixture, run dockerly, build the image,
// start it and expect HTTP 200 on "/". Needs a running Docker daemon.
//
//   node scripts/smoke.mjs                 # all fixtures
//   node scripts/smoke.mjs node-express go-http
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixturesDir = path.join(root, "test", "fixtures");
const cli = path.join(root, "dist", "cli.js");

/** Fixtures started with `docker compose up` instead of a single container. */
const COMPOSE = new Set(["monorepo"]);
const TIMEOUT_MS = 180_000;

const wanted = process.argv.slice(2);
const fixtures = fs
  .readdirSync(fixturesDir)
  .filter((f) => !wanted.length || wanted.includes(f))
  .sort();

if (!fs.existsSync(cli)) {
  console.error("dist/cli.js not found; run `npm run build` first.");
  process.exit(1);
}

const results = [];
for (const name of fixtures) {
  const started = Date.now();
  let ok = false;
  let error = "";
  try {
    if (COMPOSE.has(name)) await smokeCompose(name);
    else await smokeImage(name);
    ok = true;
  } catch (e) {
    error = e.message;
  }
  const secs = ((Date.now() - started) / 1000).toFixed(0);
  results.push({ name, ok, secs, error });
  console.log(`${ok ? "PASS" : "FAIL"} ${name} (${secs}s)${ok ? "" : `\n  ${error}`}`);
}

console.log("\n" + results.map((r) => `${r.ok ? "✓" : "✗"} ${r.name} ${r.secs}s`).join("\n"));
process.exit(results.every((r) => r.ok) ? 0 : 1);

// ---------------------------------------------------------------------------

function prepare(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `dockerly-smoke-${name}-`));
  fs.cpSync(path.join(fixturesDir, name), dir, { recursive: true });
  run("node", [cli, dir, "--yes", "--force", "--healthcheck"], { quiet: true });
  return dir;
}

async function smokeImage(name) {
  const dir = prepare(name);
  const tag = `dockerly-smoke-${name}`;
  const container = `${tag}-${process.pid}`;
  const port = Number(fs.readFileSync(path.join(dir, "Dockerfile"), "utf8").match(/^EXPOSE (\d+)/m)[1]);

  run("docker", ["build", "-t", tag, dir]);
  run("docker", ["run", "-d", "--name", container, "-p", `127.0.0.1::${port}`, tag], { quiet: true });
  try {
    const hostPort = execFileSync("docker", ["port", container, String(port)], { encoding: "utf8" })
      .trim()
      .split("\n")[0]
      .split(":")
      .pop();
    await waitFor200(`http://127.0.0.1:${hostPort}/`, () => logs(["logs", container]));
    await waitForHealthy(container);
  } finally {
    spawnSync("docker", ["rm", "-f", container], { stdio: "ignore" });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function smokeCompose(name) {
  const dir = prepare(name);
  const project = `dockerly-smoke-${name}`.replace(/[^a-z0-9-]/g, "");
  const compose = ["compose", "-p", project, "-f", path.join(dir, "docker-compose.yml")];
  try {
    run("docker", [...compose, "up", "-d", "--build", "--wait", "--wait-timeout", "180"]);
    const ps = JSON.parse(
      "[" +
        execFileSync("docker", [...compose, "ps", "--format", "json"], { encoding: "utf8" })
          .trim()
          .split("\n")
          .join(",") +
        "]",
    ).flat();
    const published = ps.flatMap((s) => (s.Publishers ?? []).filter((p) => p.PublishedPort).map((p) => p.PublishedPort));
    const appPorts = [...new Set(published)].filter((p) => p !== 15672);
    if (!appPorts.length) throw new Error("no published ports found");
    for (const p of appPorts) {
      await waitFor200(`http://127.0.0.1:${p}/`, () => logs([...compose, "logs"]));
    }
  } finally {
    spawnSync("docker", [...compose, "down", "-v", "--remove-orphans"], { stdio: "ignore" });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function waitFor200(url, getLogs) {
  const deadline = Date.now() + TIMEOUT_MS;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.status === 200) return;
      last = `HTTP ${res.status}`;
    } catch (e) {
      last = e.cause?.code ?? e.message;
    }
    await sleep(1000);
  }
  throw new Error(`${url} never returned 200 (last: ${last})\n${getLogs()}`);
}

/** The image's HEALTHCHECK should turn healthy once the app answers. */
async function waitForHealthy(container) {
  const deadline = Date.now() + 90_000;
  let status = "";
  while (Date.now() < deadline) {
    status = execFileSync("docker", ["inspect", "-f", "{{if .State.Health}}{{.State.Health.Status}}{{end}}", container], {
      encoding: "utf8",
    }).trim();
    if (status === "healthy" || status === "") return;
    if (status === "unhealthy") break;
    await sleep(2000);
  }
  throw new Error(`container health is "${status}"`);
}

function logs(args) {
  const r = spawnSync("docker", args, { encoding: "utf8" });
  return ((r.stdout ?? "") + (r.stderr ?? "")).split("\n").slice(-40).join("\n");
}

function run(cmd, args, { quiet = false } = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", stdio: quiet ? "pipe" : ["ignore", "pipe", "pipe"] });
  if (r.status !== 0) {
    const out = ((r.stdout ?? "") + (r.stderr ?? "")).split("\n").slice(-60).join("\n");
    throw new Error(`${cmd} ${args.join(" ")} failed:\n${out}`);
  }
  return r.stdout;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
