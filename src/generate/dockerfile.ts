import type { GenerateOptions, ProjectInfo } from "../types.js";

const cmd = (a: string[]) => JSON.stringify(a);
const lines = (...parts: (string | string[] | false | undefined)[]) =>
  parts.flat().filter((l): l is string => l !== false && l !== undefined).join("\n") + "\n";

export function generateDockerfile(p: ProjectInfo, opts: GenerateOptions = {}): string {
  switch (p.language) {
    case "node":
      return p.nodeKind === "static" ? nodeStatic(p, opts) : nodeApp(p, opts);
    case "python":
      return python(p, opts);
    case "go":
      return go(p, opts);
    case "java":
      return java(p, opts);
  }
}

// ---------------------------------------------------------------- helpers

function envLines(env: Record<string, string> | undefined): string[] {
  return Object.entries(env ?? {}).map(([k, v]) => `ENV ${k}=${v}`);
}

/** HEALTHCHECK using busybox wget (alpine images) or python (slim images). */
function healthcheck(p: ProjectInfo, opts: GenerateOptions, tool: "wget" | "python"): string[] {
  if (opts.healthcheck === undefined) return [];
  const pathPart = opts.healthcheck.startsWith("/") ? opts.healthcheck : `/${opts.healthcheck}`;
  const url = `http://127.0.0.1:${p.port}${pathPart}`;
  const check =
    tool === "wget"
      ? `wget -qO- ${url} > /dev/null || exit 1`
      : `python -c "import urllib.request; urllib.request.urlopen('${url}', timeout=4)" || exit 1`;
  return [
    `HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \\`,
    `  CMD ${check}`,
  ];
}

// ------------------------------------------------------------------- node

function nodeInstall(p: ProjectInfo): { setup: string[]; copy: string; install: string; prune: string } {
  switch (p.pm) {
    case "pnpm":
      return {
        setup: ["RUN corepack enable 2>/dev/null || npm install -g pnpm"],
        copy: "COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml* .npmrc* ./",
        install: "RUN pnpm install --frozen-lockfile",
        prune: "RUN pnpm prune --prod",
      };
    case "yarn":
      return {
        setup: ["RUN command -v yarn > /dev/null || npm install -g yarn"],
        copy: "COPY package.json yarn.lock .npmrc* ./",
        install: "RUN yarn install --frozen-lockfile",
        prune: "RUN yarn install --production --frozen-lockfile --ignore-scripts --prefer-offline",
      };
    case "yarn-berry":
      return {
        setup: ["RUN corepack enable"],
        // Berry needs .yarnrc.yml and .yarn/releases, so copy everything up front.
        copy: "COPY . .",
        install: "RUN yarn install --immutable",
        prune: "",
      };
    default:
      return {
        setup: [],
        copy: "COPY package.json package-lock.json* .npmrc* ./",
        install: "RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi",
        prune: "RUN npm prune --omit=dev",
      };
  }
}

function nodeApp(p: ProjectInfo, opts: GenerateOptions): string {
  const i = nodeInstall(p);
  const base = `node:${p.version}-alpine`;

  let runtimeCopy: string[];
  switch (p.nodeKind) {
    case "next-standalone":
      runtimeCopy = [
        "COPY --from=build --chown=node:node /app/.next/standalone ./",
        "COPY --from=build --chown=node:node /app/.next/static ./.next/static",
        "COPY --from=build --chown=node:node /app/public ./public",
      ];
      break;
    case "nuxt":
      runtimeCopy = ["COPY --from=build --chown=node:node /app/.output ./.output"];
      break;
    default:
      runtimeCopy = ["COPY --from=build --chown=node:node /app ./"];
  }

  return lines(
    "# syntax=docker/dockerfile:1",
    "",
    "# ---- dependencies",
    `FROM ${base} AS deps`,
    "WORKDIR /app",
    i.setup,
    i.copy,
    i.install,
    "",
    "# ---- build",
    "FROM deps AS build",
    p.pm === "yarn-berry" ? [] : "COPY . .",
    p.buildCmd ? `RUN ${p.buildCmd}` : [],
    p.nodeKind === "next-standalone" ? "RUN mkdir -p public" : [],
    p.prune && i.prune ? i.prune : [],
    "",
    "# ---- runtime",
    `FROM ${base}`,
    "WORKDIR /app",
    "ENV NODE_ENV=production",
    `ENV PORT=${p.port}`,
    envLines(p.env),
    runtimeCopy,
    "USER node",
    "",
    `EXPOSE ${p.port}`,
    healthcheck(p, opts, "wget"),
    `CMD ${cmd(p.startCmd)}`,
  );
}

function nodeStatic(p: ProjectInfo, opts: GenerateOptions): string {
  const i = nodeInstall(p);
  return lines(
    "# syntax=docker/dockerfile:1",
    "",
    "# ---- build",
    `FROM node:${p.version}-alpine AS build`,
    "WORKDIR /app",
    i.setup,
    i.copy,
    i.install,
    p.pm === "yarn-berry" ? [] : "COPY . .",
    `RUN ${p.buildCmd ?? "npm run build"}`,
    "",
    "# ---- serve with nginx",
    "FROM nginx:1.27-alpine",
    // SPA fallback so client-side routes resolve to index.html
    `RUN printf 'server {\\n  listen ${p.port};\\n  root /usr/share/nginx/html;\\n  location / {\\n    try_files $uri $uri/ /index.html;\\n  }\\n}\\n' > /etc/nginx/conf.d/default.conf`,
    `COPY --from=build /app/${p.staticDir ?? "dist"} /usr/share/nginx/html`,
    `EXPOSE ${p.port}`,
    healthcheck(p, opts, "wget"),
    `CMD ${cmd(p.startCmd)}`,
  );
}

// ----------------------------------------------------------------- python

function python(p: ProjectInfo, opts: GenerateOptions): string {
  const extra = p.pyExtra ?? [];
  let install: string[];
  let pipExtra = "pip install";

  switch (p.pyDeps) {
    case "requirements":
      install = ["COPY requirements.txt ./", "RUN pip install -r requirements.txt"];
      break;
    case "pipfile":
      install = [
        "RUN pip install pipenv",
        "COPY Pipfile Pipfile.lock* ./",
        "RUN if [ -f Pipfile.lock ]; then pipenv install --system --deploy; else pipenv install --system --skip-lock; fi",
      ];
      break;
    case "poetry":
      install = [
        "RUN pip install poetry",
        "COPY pyproject.toml poetry.lock* ./",
        "RUN poetry config virtualenvs.create false \\",
        "  && poetry install --no-root --only main --no-interaction --no-ansi",
      ];
      break;
    case "uv":
      install = [
        "RUN pip install uv",
        "ENV VIRTUAL_ENV=/opt/venv UV_PROJECT_ENVIRONMENT=/opt/venv PATH=/opt/venv/bin:$PATH",
        "COPY pyproject.toml uv.lock* ./",
        "RUN if [ -f uv.lock ]; then uv sync --frozen --no-dev --no-install-project; \\",
        "    else uv sync --no-dev --no-install-project; fi",
      ];
      pipExtra = "uv pip install";
      break;
    default: {
      const reqs = p.pyRequirements;
      install = reqs
        ? reqs.length
          ? [`RUN pip install ${reqs.map((r) => JSON.stringify(r)).join(" ")}`]
          : []
        : ["COPY . .", "RUN pip install ."];
    }
  }

  const copied = install.includes("COPY . .");
  return lines(
    `FROM python:${p.version}-slim`,
    "ENV PYTHONDONTWRITEBYTECODE=1 \\",
    "    PYTHONUNBUFFERED=1 \\",
    "    PIP_NO_CACHE_DIR=1 \\",
    "    PIP_DISABLE_PIP_VERSION_CHECK=1",
    envLines(p.env),
    "WORKDIR /app",
    "",
    install,
    extra.length ? `RUN ${pipExtra} ${extra.join(" ")}` : [],
    copied ? [] : "COPY . .",
    "",
    "RUN useradd --create-home --uid 10001 appuser && chown -R appuser /app",
    "USER appuser",
    "",
    `EXPOSE ${p.port}`,
    healthcheck(p, opts, "python"),
    `CMD ${cmd(p.startCmd)}`,
  );
}

// --------------------------------------------------------------------- go

function go(p: ProjectInfo, opts: GenerateOptions): string {
  return lines(
    "# syntax=docker/dockerfile:1",
    "",
    `FROM golang:${p.version}-alpine AS build`,
    "WORKDIR /src",
    "COPY go.mod go.sum* ./",
    "RUN go mod download",
    "COPY . .",
    `RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server ${p.goMain}`,
    "",
    "FROM alpine:3.20",
    "RUN apk add --no-cache ca-certificates tzdata && adduser -D -u 10001 app",
    "WORKDIR /app",
    "COPY --from=build /out/server /app/server",
    "USER app",
    "",
    `EXPOSE ${p.port}`,
    healthcheck(p, opts, "wget"),
    `CMD ${cmd(p.startCmd)}`,
  );
}

// ------------------------------------------------------------------- java

function java(p: ProjectInfo, opts: GenerateOptions): string {
  const v = p.version;
  const quarkus = p.framework === "quarkus";
  let build: string[];

  if (p.buildTool === "maven") {
    build = [
      `FROM maven:3.9-eclipse-temurin-${v} AS build`,
      "WORKDIR /src",
      "COPY . .",
      "RUN --mount=type=cache,target=/root/.m2 mvn -B -q package -DskipTests",
    ];
  } else {
    const task = p.framework === "spring-boot" ? "bootJar" : quarkus ? "quarkusBuild" : "build -x test";
    build = p.wrapper
      ? [
          `FROM eclipse-temurin:${v}-jdk AS build`,
          "WORKDIR /src",
          "COPY . .",
          // Strip CRLF in case the repo was checked out on Windows
          "RUN sed -i 's/\\r$//' gradlew && chmod +x gradlew",
          `RUN --mount=type=cache,target=/root/.gradle ./gradlew ${task} --no-daemon`,
        ]
      : [
          `FROM gradle:jdk${v} AS build`,
          "WORKDIR /src",
          "COPY . .",
          `RUN --mount=type=cache,target=/home/gradle/.gradle gradle ${task} --no-daemon`,
        ];
  }

  const outDir = p.buildTool === "maven" ? "target" : "build";
  const collect = quarkus
    ? `RUN mkdir -p /out && cp -r ${outDir}/quarkus-app /out/quarkus-app`
    : [
        `RUN mkdir -p /out && cp "$(ls ${outDir === "target" ? "target" : "build/libs"}/*.jar \\`,
        `    | grep -vE '(-sources|-javadoc|-plain|-tests)\\.jar$' | head -n 1)" /out/app.jar`,
      ];

  return lines(
    "# syntax=docker/dockerfile:1",
    "",
    build,
    collect,
    "",
    `FROM eclipse-temurin:${v}-jre-alpine`,
    "RUN adduser -D -u 10001 app",
    "WORKDIR /app",
    'ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75"',
    envLines(p.env),
    "COPY --from=build --chown=app /out/ /app/",
    "USER app",
    "",
    `EXPOSE ${p.port}`,
    healthcheck(p, opts, "wget"),
    `CMD ${cmd(p.startCmd)}`,
  );
}
