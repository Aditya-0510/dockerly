# Roadmap

## Up next
- [ ] Smoke tests for every supported framework (Nuxt, SvelteKit, Astro, Angular, Streamlit, Quarkus, pnpm/yarn…)
- [ ] Env var discovery → generate `.env.example` and wire into compose
- [ ] `--dev` mode: `docker-compose.dev.yml` with bind mounts + hot reload
- [ ] Rust and .NET support
- [ ] `dockerly doctor` — lint existing Dockerfiles (root user, `latest` tags, secrets, layer order)

## Detection
- [ ] JS workspace monorepos (`workspace:*` deps, build from root)
- [ ] Bun and Deno
- [ ] Ports from config files (`.env`, `application.yml`, `vite.config`…)
- [ ] More services: Elasticsearch, Kafka, MinIO, Mailpit, Memcached
- [ ] Database migrations (Prisma, Alembic, Django, Flyway)

## Languages
- [ ] Ruby / Rails
- [ ] PHP / Laravel
- [ ] Elixir / Phoenix

## Images
- [ ] `--distroless` option and pinned base image digests
- [ ] BuildKit cache mounts for npm, pip and Go
- [ ] Multi-arch builds (amd64 + arm64)

## Beyond Docker
- [ ] `--ci github` — build and push to GHCR / Docker Hub
- [ ] Deploy configs: Kubernetes / Helm, Fly.io, Railway, Render, Cloud Run

## Developer experience
- [ ] Interactive overrides (framework, start command, services)
- [ ] `dockerly.json` config file
- [ ] Update mode that preserves manual edits
- [ ] `--json` output of detection results

## Distribution
- [ ] VS Code extension
- [ ] GitHub Action
- [ ] Standalone binary (no Node required)
