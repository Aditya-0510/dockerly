import type { ProjectInfo } from "../types.js";

const cmd = (a: string[]) => JSON.stringify(a);

export function generateDockerfile(p: ProjectInfo): string {
  switch (p.language) {
    case "node":
      return p.framework === "vite" ? nodeStatic(p) : nodeApp(p);
    case "python":
      return python(p);
    case "go":
      return go(p);
  }
}

function installCmd(p: ProjectInfo): { copy: string; run: string } {
  switch (p.pm) {
    case "pnpm":
      return {
        copy: "COPY package.json pnpm-lock.yaml* ./",
        run: "RUN corepack enable && pnpm install --frozen-lockfile",
      };
    case "yarn":
      return {
        copy: "COPY package.json yarn.lock* ./",
        run: "RUN corepack enable && yarn install --frozen-lockfile",
      };
    default:
      return {
        copy: "COPY package.json package-lock.json* ./",
        run: "RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi",
      };
  }
}

function nodeApp(p: ProjectInfo): string {
  const i = installCmd(p);
  return [
    `FROM node:${p.version}-alpine`,
    `WORKDIR /app`,
    ``,
    i.copy,
    i.run,
    ``,
    `COPY . .`,
    ...(p.buildCmd ? [`RUN ${p.buildCmd}`, ``] : []),
    `ENV NODE_ENV=production`,
    `RUN chown -R node:node /app`,
    `USER node`,
    ``,
    `EXPOSE ${p.port}`,
    `CMD ${cmd(p.startCmd)}`,
    ``,
  ].join("\n");
}

function nodeStatic(p: ProjectInfo): string {
  const i = installCmd(p);
  return [
    `FROM node:${p.version}-alpine AS build`,
    `WORKDIR /app`,
    i.copy,
    i.run,
    `COPY . .`,
    `RUN ${p.buildCmd ?? "npm run build"}`,
    ``,
    `FROM nginx:alpine`,
    `COPY --from=build /app/dist /usr/share/nginx/html`,
    `EXPOSE 80`,
    `CMD ["nginx", "-g", "daemon off;"]`,
    ``,
  ].join("\n");
}

function python(p: ProjectInfo): string {
  let install: string[];
  switch (p.pyDeps) {
    case "requirements":
      install = [
        `COPY requirements.txt ./`,
        `RUN pip install --no-cache-dir -r requirements.txt`,
        `COPY . .`,
      ];
      break;
    case "pipfile":
      install = [
        `RUN pip install --no-cache-dir pipenv`,
        `COPY Pipfile Pipfile.lock* ./`,
        `RUN pipenv install --system --deploy || pipenv install --system`,
        `COPY . .`,
      ];
      break;
    default:
      install = [`COPY . .`, `RUN pip install --no-cache-dir .`];
  }
  return [
    `FROM python:${p.version}-slim`,
    `WORKDIR /app`,
    `ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1`,
    ``,
    ...install,
    ``,
    `RUN useradd --create-home appuser && chown -R appuser /app`,
    `USER appuser`,
    ``,
    `EXPOSE ${p.port}`,
    `CMD ${cmd(p.startCmd)}`,
    ``,
  ].join("\n");
}

function go(p: ProjectInfo): string {
  return [
    `FROM golang:${p.version}-alpine AS build`,
    `WORKDIR /src`,
    `COPY go.mod go.sum* ./`,
    `RUN go mod download`,
    `COPY . .`,
    `RUN CGO_ENABLED=0 go build -o /out/server ${p.goMain}`,
    ``,
    `FROM alpine:3.20`,
    `RUN adduser -D app`,
    `WORKDIR /app`,
    `COPY --from=build /out/server /app/server`,
    `USER app`,
    `EXPOSE ${p.port}`,
    `CMD ${cmd(p.startCmd)}`,
    ``,
  ].join("\n");
}
