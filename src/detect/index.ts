import path from "node:path";
import { detectNode } from "./node.js";
import { detectPython } from "./python.js";
import { detectGo } from "./go.js";
import { detectJava } from "./java.js";
import { subdirs } from "../utils/fs.js";
import type { ProjectInfo } from "../types.js";

/**
 * Detect the stack of a single directory. Runnable projects win over "weak"
 * ones, e.g. a Django app whose package.json only exists for Tailwind.
 */
export function detect(dir: string): ProjectInfo | undefined {
  const found = [detectGo(dir), detectJava(dir), detectNode(dir), detectPython(dir)].filter(
    (p): p is ProjectInfo => !!p,
  );
  return found.find((p) => !p.weak) ?? found[0];
}

export interface Service {
  /** Compose service name */
  name: string;
  /** Path relative to the repo root, posix style */
  rel: string;
  dir: string;
  info: ProjectInfo;
}

const SKIP = new Set(["node_modules", "dist", "build", "target", "vendor", "venv", "coverage", "docs"]);
const GROUPS = ["apps", "services", "packages", "backend", "frontend"];

/**
 * Find runnable projects one level below the root, plus one level inside the
 * usual monorepo folders (apps/*, services/*, packages/*).
 */
export function findServices(root: string): Service[] {
  const candidates: string[] = [];
  for (const d of subdirs(root)) {
    if (d.startsWith(".") || SKIP.has(d)) continue;
    candidates.push(d);
    if (GROUPS.includes(d)) {
      for (const sub of subdirs(path.join(root, d))) {
        if (!sub.startsWith(".") && !SKIP.has(sub)) candidates.push(`${d}/${sub}`);
      }
    }
  }

  const services: Service[] = [];
  const used = new Set<string>();
  for (const rel of candidates) {
    const dir = path.join(root, rel);
    const info = detect(dir);
    if (!info || info.weak) continue;
    let name = rel.split("/").pop()!.toLowerCase().replace(/[^a-z0-9_-]/g, "-");
    while (used.has(name)) name += "-1";
    used.add(name);
    services.push({ name, rel, dir, info });
  }
  return services;
}
