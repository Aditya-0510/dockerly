import { exists, findFirst, read, subdirs } from "../utils/fs.js";
import { guessPort } from "../utils/port.js";
import type { ProjectInfo, PyDeps } from "../types.js";

const DEFAULT_PY = 12; // 3.12
const ENTRY_FILES = [
  "main.py",
  "app.py",
  "server.py",
  "run.py",
  "streamlit_app.py",
  "app/main.py",
  "src/main.py",
  "src/app.py",
];

export function detectPython(dir: string): ProjectInfo | undefined {
  const pyproject = read(dir, "pyproject.toml");
  const requirements = read(dir, "requirements.txt");
  const pipfile = read(dir, "Pipfile");
  if (pyproject === undefined && requirements === undefined && pipfile === undefined) return undefined;

  let pyDeps: PyDeps;
  if (exists(dir, "uv.lock") || /^\[tool\.uv\]/m.test(pyproject ?? "")) pyDeps = "uv";
  else if (exists(dir, "poetry.lock") || /^\[tool\.poetry\]/m.test(pyproject ?? "")) pyDeps = "poetry";
  else if (requirements !== undefined) pyDeps = "requirements";
  else if (pipfile !== undefined) pyDeps = "pipfile";
  else pyDeps = "pyproject";

  const deps = parseDeps([pyproject, requirements, pipfile].filter(Boolean).join("\n"));
  const hasDep = (n: string) => deps.includes(n);
  const allText = [pyproject, requirements, pipfile].join("\n").toLowerCase();

  const warnings: string[] = [];
  const pyExtra: string[] = [];
  const entry = findFirst(dir, ENTRY_FILES);
  const entrySrc = entry ? (read(dir, entry) ?? "") : "";
  const mod = entry ? entry.replace(/\.py$/, "").replace(/\//g, ".") : "main";

  let framework: string | undefined;
  let port = 8000;
  let startCmd: string[] | undefined;
  let env: Record<string, string> | undefined;
  const need = (pkg: string) => {
    if (!hasDep(pkg)) pyExtra.push(pkg);
  };

  if (hasDep("django") && exists(dir, "manage.py")) {
    framework = "django";
    const wsgi = subdirs(dir).find((d) => exists(dir, d, "wsgi.py"));
    if (wsgi) {
      startCmd = ["gunicorn", "--bind", "0.0.0.0:8000", `${wsgi}.wsgi:application`];
      need("gunicorn");
    } else {
      startCmd = ["python", "manage.py", "runserver", "0.0.0.0:8000"];
    }
    warnings.push("Django: add your host to ALLOWED_HOSTS and run collectstatic if you serve static files.");
  } else if (hasDep("fastapi")) {
    framework = "fastapi";
    const v = entrySrc.match(/^(\w+)\s*=\s*FastAPI\(/m)?.[1] ?? "app";
    startCmd = ["uvicorn", `${mod}:${v}`, "--host", "0.0.0.0", "--port", "8000"];
    if (!allText.includes("fastapi[standard]")) need("uvicorn");
  } else if (hasDep("flask")) {
    framework = "flask";
    port = 5000;
    const v = entrySrc.match(/^(\w+)\s*=\s*Flask\(/m)?.[1];
    if (v) {
      startCmd = ["gunicorn", "--bind", "0.0.0.0:5000", `${mod}:${v}`];
      need("gunicorn");
    } else {
      startCmd = ["flask", "--app", mod, "run", "--host=0.0.0.0", "--port=5000"];
    }
  } else if (hasDep("streamlit")) {
    framework = "streamlit";
    port = 8501;
    startCmd = [
      "streamlit",
      "run",
      entry ?? "app.py",
      "--server.port=8501",
      "--server.address=0.0.0.0",
      "--server.headless=true",
    ];
  } else if (hasDep("gradio")) {
    framework = "gradio";
    port = 7860;
    env = { GRADIO_SERVER_NAME: "0.0.0.0" };
    if (entry) startCmd = ["python", entry];
  } else if (entry) {
    startCmd = ["python", entry];
    port = guessPort(entrySrc) ?? port;
  }

  return {
    language: "python",
    framework,
    version: pythonVersion(dir, pyproject),
    port,
    startCmd: startCmd ?? ["python", "main.py"],
    weak: !startCmd,
    env,
    pyDeps,
    pyExtra,
    pyRequirements: pyDeps === "pyproject" ? projectDependencies(pyproject ?? "") : undefined,
    deps,
    warnings,
  };
}

/** The `[project] dependencies = [...]` array from pyproject.toml, verbatim. */
export function projectDependencies(pyproject: string): string[] | undefined {
  const section = pyproject.split(/^\[project\]\s*$/m)[1]?.split(/^\[(?!\s*["'\]])/m)[0];
  const start = section?.match(/^dependencies\s*=\s*\[/m);
  if (!section || !start) return undefined;
  // Walk the array, honouring quotes so "pkg[extra]" doesn't end it early.
  const out: string[] = [];
  let quote = "";
  let cur = "";
  for (const ch of section.slice(start.index! + start[0].length)) {
    if (quote) {
      if (ch === quote) {
        out.push(cur);
        cur = "";
        quote = "";
      } else cur += ch;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "]") return out;
  }
  return undefined;
}

/** Normalised package names from requirements/pyproject/Pipfile text. */
export function parseDeps(text: string): string[] {
  const names = new Set<string>();
  const norm = (s: string) => s.toLowerCase().replace(/_/g, "-");
  // requirements.txt lines, Pipfile/poetry `name = "..."` keys
  for (const m of text.matchAll(/^\s*([A-Za-z][\w.-]*)\s*(?:\[[^\]]*\])?\s*(?:[=<>!~;]|$)/gm)) {
    names.add(norm(m[1]));
  }
  // PEP 621 dependency strings: "fastapi>=0.100", "uvicorn[standard]"
  for (const m of text.matchAll(/["']([A-Za-z][\w.-]*)\s*(?:\[[^\]]*\])?\s*(?:[=<>!~;,]|["'])/g)) {
    names.add(norm(m[1]));
  }
  return [...names];
}

function pythonVersion(dir: string, pyproject?: string): string {
  const pinned = (read(dir, ".python-version") ?? "").match(/(3\.\d+)/);
  if (pinned) return pinned[1];
  const req = (pyproject ?? "").match(
    /(?:requires-python|^python)\s*=\s*["']\s*([>=^~]*)\s*3\.(\d+)/m,
  );
  if (req) {
    const minor = Number(req[2]);
    // Lower bounds (">=3.9", "^3.10") get a current Python; exact pins keep their version.
    const exact = req[1] === "==" || req[1] === "" || req[1] === "~";
    return exact ? `3.${minor}` : `3.${Math.max(minor, DEFAULT_PY)}`;
  }
  return `3.${DEFAULT_PY}`;
}
