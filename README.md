# dockerly

[![npm version](https://img.shields.io/npm/v/@saiaditya10/dockerly)](https://www.npmjs.com/package/@saiaditya10/dockerly)
[![npm downloads](https://img.shields.io/npm/dm/@saiaditya10/dockerly)](https://www.npmjs.com/package/@saiaditya10/dockerly)
[![CI](https://github.com/Aditya-0510/dockerize/actions/workflows/ci.yml/badge.svg)](https://github.com/Aditya-0510/dockerize/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/@saiaditya10/dockerly)](LICENSE)

Detects your project's stack and generates a production-ready `Dockerfile`, `.dockerignore` and `docker-compose.yml`.

📦 **npm:** [@saiaditya10/dockerly](https://www.npmjs.com/package/@saiaditya10/dockerly)

```bash
npm i -g @saiaditya10/dockerly
npx dockerly                      # run in the project directory
npx dockerly ./api --dry-run      # preview without writing

# or without installing
npx @saiaditya10/dockerly
```

## Options

| Flag | Description |
| --- | --- |
| `--dry-run` | Print the files instead of writing them |
| `-f, --force` | Overwrite existing files |
| `-p, --port <n>` | Container port (single project only) |
| `--no-compose` | Skip `docker-compose.yml` |
| `--healthcheck [path]` | Add a `HEALTHCHECK` that requests this HTTP path (default `/`) |
| `-b, --build` | Run `docker build` (or `docker compose build` for multiple services) afterwards |
| `-t, --tag <name>` | Image tag used with `--build` |
| `-y, --yes` | Don't prompt |

## What it supports

### Node.js
npm, yarn (classic and Berry) and pnpm, detected from the lockfile or the `packageManager` field. The Node version comes from `.nvmrc`, `.node-version` or `engines`.

| Framework | Image |
| --- | --- |
| Express, Fastify, Koa, Hapi, Hono, NestJS, Remix, React Router | Multi-stage build, dev dependencies pruned |
| Next.js | `output: "standalone"` gets a slim standalone image; otherwise `next start` |
| Nuxt | Runs the Nitro `.output` bundle only |
| SvelteKit | `adapter-node` runs as a server; `adapter-static` is served by nginx |
| Astro | `@astrojs/node` runs as a server; otherwise static nginx |
| Vite, Create React App, Angular | Static build served by nginx with SPA fallback |

### Python
`requirements.txt`, Poetry, uv, Pipenv and plain `pyproject.toml`. The Python version comes from `.python-version` or `requires-python`.

| Framework | Command |
| --- | --- |
| FastAPI | `uvicorn module:app` (installs uvicorn if missing) |
| Flask | `gunicorn module:app` (installs gunicorn if missing) |
| Django | `gunicorn project.wsgi` |
| Streamlit, Gradio | Bound to `0.0.0.0` on their default ports |

### Go
`go.mod`, with `main.go` at the root or under `cmd/<name>`. Builds a static binary on Alpine.

### Java
Maven and Gradle (wrapper or not), for Spring Boot, Quarkus and Micronaut. Builds with a JDK image and runs on a JRE Alpine image.

### Docker Compose
Infrastructure services are added when a matching client library is found:

| Service | Detected from (examples) |
| --- | --- |
| Postgres | `pg`, `psycopg2`, `asyncpg`, `pgx`, `postgresql` (JDBC) |
| MySQL | `mysql2`, `mysqlclient`, `pymysql`, `mysql-connector-j` |
| MongoDB | `mongoose`, `pymongo`, `motor`, `spring-boot-starter-data-mongodb` |
| Redis | `redis`, `ioredis`, `bullmq`, `go-redis`, `jedis` |
| RabbitMQ | `amqplib`, `pika`, `amqp091-go`, `spring-boot-starter-amqp` |

Each one gets a health check, and the app waits for it with `depends_on: condition: service_healthy`. Connection settings are passed as env vars such as `DATABASE_URL` and `REDIS_URL`, or `SPRING_DATASOURCE_URL` for Java. An existing `.env` or `.env.example` is wired in as an optional `env_file`.

### Monorepos
When the root itself isn't runnable, dockerly looks for services in sub-folders and in `apps/*`, `services/*` and `packages/*`. It writes a Dockerfile per service and one root `docker-compose.yml`, with host-port clashes resolved. Library packages are skipped.

## Development

```bash
npm install
npm run build
npm test              # unit tests
npm run smoke         # builds and runs every fixture in test/fixtures (needs Docker)
npm run smoke -- go-http node-express   # just some fixtures
npm link              # try the CLI locally
```

## License

MIT © K L N Sai Aditya
