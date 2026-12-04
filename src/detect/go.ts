import fs from "node:fs";
import path from "node:path";
import { exists, read } from "../utils/fs.js";
import { guessPort } from "../utils/port.js";
import type { ProjectInfo } from "../types.js";

export function detectGo(dir: string): ProjectInfo | undefined {
  const mod = read(dir, "go.mod");
  if (!mod) return undefined;

  const v = mod.match(/^go\s+(\d+\.\d+)/m);
  const deps = Array.from(mod.matchAll(/^\s*(?:require\s+)?([\w.\-/]+)\s+v\d[\w.\-+]*/gm)).map(
    (m) => m[1],
  );

  const warnings: string[] = [];
  let goMain: string | undefined = exists(dir, "main.go") ? "." : undefined;
  if (!goMain && exists(dir, "cmd")) {
    const subs = fs
      .readdirSync(path.join(dir, "cmd"), { withFileTypes: true })
      .filter((e) => e.isDirectory());
    if (subs.length) {
      goMain = `./cmd/${subs[0].name}`;
      if (subs.length > 1) {
        warnings.push(
          `Multiple commands in cmd/ (${subs.map((s) => s.name).join(", ")}); building ${goMain}.`,
        );
      }
    }
  }

  let framework: string | undefined;
  if (deps.some((d) => d.includes("gin-gonic/gin"))) framework = "gin";
  else if (deps.some((d) => d.includes("labstack/echo"))) framework = "echo";
  else if (deps.some((d) => d.includes("gofiber/fiber"))) framework = "fiber";
  else if (deps.some((d) => d.includes("go-chi/chi"))) framework = "chi";

  const mainSrc = goMain ? read(dir, goMain, "main.go") : undefined;

  return {
    language: "go",
    framework,
    version: v ? v[1] : "1.23",
    port: (mainSrc && guessPort(mainSrc)) || 8080,
    startCmd: ["/app/server"],
    goMain: goMain ?? ".",
    weak: !goMain,
    deps,
    warnings,
  };
}
