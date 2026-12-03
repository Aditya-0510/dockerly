import fs from "node:fs";
import path from "node:path";
import { exists, read } from "../utils/fs.js";
import type { ProjectInfo } from "../types.js";

export function detectGo(dir: string): ProjectInfo | undefined {
  const mod = read(dir, "go.mod");
  if (!mod) return undefined;

  const v = mod.match(/^go\s+(\d+\.\d+)/m);
  const deps = Array.from(mod.matchAll(/^\s*([\w.\-/]+)\s+v[\d.]+/gm)).map((m) => m[1]);

  let goMain = ".";
  if (!exists(dir, "main.go") && exists(dir, "cmd")) {
    const sub = fs
      .readdirSync(path.join(dir, "cmd"), { withFileTypes: true })
      .find((e) => e.isDirectory());
    if (sub) goMain = `./cmd/${sub.name}`;
  }

  let framework: string | undefined;
  if (deps.some((d) => d.includes("gin-gonic/gin"))) framework = "gin";
  else if (deps.some((d) => d.includes("labstack/echo"))) framework = "echo";
  else if (deps.some((d) => d.includes("gofiber/fiber"))) framework = "fiber";

  return {
    language: "go",
    framework,
    version: v ? v[1] : "1.22",
    port: 8080,
    startCmd: ["/app/server"],
    goMain,
    deps,
  };
}
