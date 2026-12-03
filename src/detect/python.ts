import fs from "node:fs";
import path from "node:path";
import { exists, read } from "../utils/fs.js";
import type { ProjectInfo } from "../types.js";

export function detectPython(dir: string): ProjectInfo | undefined {
  const pyDeps = exists(dir, "requirements.txt")
    ? "requirements"
    : exists(dir, "pyproject.toml")
      ? "pyproject"
      : exists(dir, "Pipfile")
        ? "pipfile"
        : undefined;
  if (!pyDeps) return undefined;

  const text = [
    read(dir, "requirements.txt"),
    read(dir, "pyproject.toml"),
    read(dir, "Pipfile"),
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();

  const deps = Array.from(text.matchAll(/^\s*["']?([a-z0-9_.-]+)/gm)).map((m) => m[1]);
  const has = (n: string) => new RegExp(`(^|[^a-z0-9_-])${n}([^a-z0-9_-]|$)`).test(text);

  let framework: string | undefined;
  let port = 8000;
  let startCmd: string[] = ["python", "main.py"];
  const entry = ["main.py", "app.py", "server.py"].find((f) => exists(dir, f));
  const mod = entry?.replace(/\.py$/, "") ?? "main";

  if (has("django") && exists(dir, "manage.py")) {
    framework = "django";
    const wsgi = findWsgi(dir);
    startCmd = wsgi
      ? ["gunicorn", "--bind", "0.0.0.0:8000", `${wsgi}:application`]
      : ["python", "manage.py", "runserver", "0.0.0.0:8000"];
  } else if (has("fastapi")) {
    framework = "fastapi";
    startCmd = ["uvicorn", `${mod}:app`, "--host", "0.0.0.0", "--port", "8000"];
  } else if (has("flask")) {
    framework = "flask";
    port = 5000;
    startCmd = ["flask", "--app", mod, "run", "--host=0.0.0.0", "--port=5000"];
  } else if (entry) {
    startCmd = ["python", entry];
  }

  const ver = (read(dir, ".python-version") ?? "").match(/(\d+\.\d+)/);
  return {
    language: "python",
    framework,
    version: ver ? ver[1] : "3.12",
    port,
    startCmd,
    pyDeps,
    deps,
  };
}

function findWsgi(dir: string): string | undefined {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory() && fs.existsSync(path.join(dir, e.name, "wsgi.py"))) {
      return `${e.name}.wsgi`;
    }
  }
  return undefined;
}
