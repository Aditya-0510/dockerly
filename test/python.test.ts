import { describe, expect, it } from "vitest";
import { generateDockerfile } from "../src/generate/dockerfile.js";
import { parseDeps, projectDependencies } from "../src/detect/python.js";
import { detectFiles } from "./helpers.js";

const fastapiMain = "from fastapi import FastAPI\napi = FastAPI()\n";

describe("python: dependency managers", () => {
  it("requirements.txt", () => {
    const info = detectFiles({ "requirements.txt": "fastapi\nuvicorn\n", "main.py": fastapiMain });
    expect(info.pyDeps).toBe("requirements");
    expect(generateDockerfile(info)).toContain("RUN pip install -r requirements.txt");
  });

  it("poetry", () => {
    const info = detectFiles({
      "pyproject.toml": '[tool.poetry]\nname="x"\n\n[tool.poetry.dependencies]\npython = "^3.11"\nflask = "^3"\n',
      "app.py": "from flask import Flask\napp = Flask(__name__)\n",
    });
    expect(info.pyDeps).toBe("poetry");
    const d = generateDockerfile(info);
    expect(d).toContain("poetry install --no-root --only main");
    expect(d).toContain("FROM python:3.12-slim");
  });

  it("uv installs into /opt/venv and adds missing packages with uv pip", () => {
    const info = detectFiles({
      "pyproject.toml": '[project]\nname="x"\ndependencies = ["fastapi"]\n',
      "uv.lock": "",
      "main.py": fastapiMain,
    });
    expect(info.pyDeps).toBe("uv");
    const d = generateDockerfile(info);
    expect(d).toContain("uv sync --frozen --no-dev --no-install-project");
    expect(d).toContain("RUN uv pip install uvicorn");
  });

  it("plain pyproject installs the declared dependencies before copying code", () => {
    const info = detectFiles({
      "pyproject.toml": '[project]\nname = "x"\ndependencies = [\n  "fastapi>=0.110",\n  "uvicorn[standard]",\n]\n',
      "main.py": fastapiMain,
    });
    expect(info.pyDeps).toBe("pyproject");
    const d = generateDockerfile(info);
    expect(d).toContain('RUN pip install "fastapi>=0.110" "uvicorn[standard]"');
    expect(d.indexOf("pip install")).toBeLessThan(d.indexOf("COPY . ."));
  });

  it("Pipfile", () => {
    const info = detectFiles({ Pipfile: '[packages]\nflask = "*"\n', "app.py": "" });
    expect(generateDockerfile(info)).toContain("pipenv install --system");
  });
});

describe("python: frameworks", () => {
  it("fastapi uses the real app variable and module path", () => {
    const info = detectFiles({ "requirements.txt": "fastapi\n", "app/main.py": fastapiMain });
    expect(info.startCmd).toEqual(["uvicorn", "app.main:api", "--host", "0.0.0.0", "--port", "8000"]);
    expect(info.pyExtra).toEqual(["uvicorn"]);
  });

  it("fastapi[standard] already includes uvicorn", () => {
    const info = detectFiles({ "requirements.txt": "fastapi[standard]\n", "main.py": fastapiMain });
    expect(info.pyExtra).toEqual([]);
  });

  it("flask runs under gunicorn", () => {
    const info = detectFiles({ "requirements.txt": "flask\n", "app.py": "app = Flask(__name__)\n" });
    expect(info.startCmd).toEqual(["gunicorn", "--bind", "0.0.0.0:5000", "app:app"]);
    expect(generateDockerfile(info)).toContain("RUN pip install gunicorn");
  });

  it("django with wsgi uses gunicorn", () => {
    const info = detectFiles({
      "requirements.txt": "Django>=5\ngunicorn\n",
      "manage.py": "",
      "mysite/wsgi.py": "",
    });
    expect(info.startCmd).toContain("mysite.wsgi:application");
    expect(info.pyExtra).toEqual([]);
  });

  it("streamlit", () => {
    const info = detectFiles({ "requirements.txt": "streamlit\n", "streamlit_app.py": "" });
    expect(info).toMatchObject({ framework: "streamlit", port: 8501 });
    expect(info.startCmd.slice(0, 3)).toEqual(["streamlit", "run", "streamlit_app.py"]);
  });

  it("gradio binds to all interfaces", () => {
    const info = detectFiles({ "requirements.txt": "gradio\n", "app.py": "" });
    expect(generateDockerfile(info)).toContain("ENV GRADIO_SERVER_NAME=0.0.0.0");
  });
});

describe("python: helpers", () => {
  it("parses dependency names from all formats", () => {
    expect(parseDeps("Flask==3.0\npsycopg2_binary>=2\n# comment\n")).toEqual(expect.arrayContaining(["flask", "psycopg2-binary"]));
    expect(parseDeps('dependencies = ["asyncpg>=0.29", "redis[hiredis]"]')).toEqual(expect.arrayContaining(["asyncpg", "redis"]));
  });

  it("reads [project] dependencies", () => {
    expect(projectDependencies('[project]\ndependencies = ["a", "b>=1"]\n[tool.x]\n')).toEqual(["a", "b>=1"]);
  });

  it("python version from requires-python", () => {
    expect(detectFiles({ "pyproject.toml": '[project]\nrequires-python = ">=3.13"\n', "main.py": "" }).version).toBe("3.13");
    expect(detectFiles({ "requirements.txt": "", "main.py": "", ".python-version": "3.11.4" }).version).toBe("3.11");
  });
});
