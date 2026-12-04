# dockerly

Detects your project's stack (Node.js, Python, Go) and generates a `Dockerfile`, `.dockerignore` and `docker-compose.yml`.

```bash
npx @saiaditya10/dockerly            # run in the project directory
npx @saiaditya10/dockerly ./api --dry-run
```

| Flag | Description |
| --- | --- |
| `--dry-run` | Print the files instead of writing them |
| `-f, --force` | Overwrite existing files |
| `-p, --port <n>` | Container port |
| `--no-compose` | Skip `docker-compose.yml` |
| `-y, --yes` | Don't prompt |

Compose adds Postgres / MySQL / MongoDB / Redis services when matching client libraries are found in your dependencies.

## Development

```bash
npm install && npm run build && npm test
npm link   # try the CLI locally
```
