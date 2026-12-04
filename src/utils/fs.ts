import fs from "node:fs";
import path from "node:path";

export function exists(dir: string, ...p: string[]): boolean {
  return fs.existsSync(path.join(dir, ...p));
}

export function read(dir: string, ...p: string[]): string | undefined {
  try {
    return fs.readFileSync(path.join(dir, ...p), "utf8");
  } catch {
    return undefined;
  }
}

export function readJson<T = any>(dir: string, ...p: string[]): T | undefined {
  const raw = read(dir, ...p);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

/** First of `files` (relative to dir) that exists. */
export function findFirst(dir: string, files: string[]): string | undefined {
  return files.find((f) => exists(dir, f));
}

export function subdirs(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
}
