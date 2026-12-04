import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detect } from "../src/detect/index.js";
import type { ProjectInfo } from "../src/types.js";

/** Create a temp project from a map of path -> contents (objects are JSON-encoded). */
export function project(files: Record<string, string | object>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dockerly-"));
  for (const [n, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true });
    fs.writeFileSync(path.join(dir, n), typeof c === "string" ? c : JSON.stringify(c));
  }
  return dir;
}

export function detectFiles(files: Record<string, string | object>): ProjectInfo {
  const info = detect(project(files));
  if (!info) throw new Error("nothing detected");
  return info;
}

export const fixture = (name: string) => path.join(__dirname, "fixtures", name);
