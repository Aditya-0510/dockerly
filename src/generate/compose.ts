import type { ProjectInfo, ServiceName } from "../types.js";

const SERVICE_DEPS: Record<ServiceName, RegExp> = {
  postgres:
    /^(pg|postgres|pg-promise|@prisma\/adapter-pg|psycopg2(-binary)?|psycopg|asyncpg|github\.com\/lib\/pq|github\.com\/jackc\/pgx.*|postgresql|r2dbc-postgresql)$/,
  mysql: /^(mysql2?|mysqlclient|pymysql|aiomysql|github\.com\/go-sql-driver\/mysql|mysql-connector-(j|java))$/,
  mongo:
    /^(mongoose|mongodb|pymongo|motor|beanie|go\.mongodb\.org\/mongo-driver.*|spring-boot-starter-data-mongodb(-reactive)?|mongodb-driver-sync)$/,
  redis:
    /^(redis|ioredis|aioredis|bullmq|bull|github\.com\/redis\/go-redis.*|github\.com\/go-redis\/redis.*|spring-boot-starter-data-redis(-reactive)?|jedis|lettuce-core)$/,
  rabbitmq:
    /^(amqplib|amqp-connection-manager|pika|aio-pika|github\.com\/rabbitmq\/amqp091-go|spring-boot-starter-amqp|spring-rabbit)$/,
};

const ORDER = Object.keys(SERVICE_DEPS) as ServiceName[];

export function inferServices(p: ProjectInfo): ServiceName[] {
  return ORDER.filter((s) => p.deps.some((d) => SERVICE_DEPS[s].test(d)));
}

interface Infra {
  yaml: string[];
  volume?: string;
  env: (lang: ProjectInfo["language"]) => Record<string, string>;
}

const INFRA: Record<ServiceName, Infra> = {
  postgres: {
    volume: "postgres-data",
    yaml: [
      "  postgres:",
      "    image: postgres:16-alpine",
      "    environment:",
      "      POSTGRES_USER: app",
      "      POSTGRES_PASSWORD: app",
      "      POSTGRES_DB: app",
      "    volumes:",
      "      - postgres-data:/var/lib/postgresql/data",
      "    healthcheck:",
      '      test: ["CMD-SHELL", "pg_isready -U app -d app"]',
      "      interval: 5s",
      "      timeout: 5s",
      "      retries: 10",
    ],
    env: (lang): Record<string, string> =>
      lang === "java"
        ? {
            SPRING_DATASOURCE_URL: "jdbc:postgresql://postgres:5432/app",
            SPRING_DATASOURCE_USERNAME: "app",
            SPRING_DATASOURCE_PASSWORD: "app",
          }
        : { DATABASE_URL: "postgresql://app:app@postgres:5432/app" },
  },
  mysql: {
    volume: "mysql-data",
    yaml: [
      "  mysql:",
      "    image: mysql:8.4",
      "    environment:",
      "      MYSQL_USER: app",
      "      MYSQL_PASSWORD: app",
      "      MYSQL_DATABASE: app",
      "      MYSQL_ROOT_PASSWORD: root",
      "    volumes:",
      "      - mysql-data:/var/lib/mysql",
      "    healthcheck:",
      '      test: ["CMD", "mysqladmin", "ping", "-h", "127.0.0.1", "-uroot", "-proot"]',
      "      interval: 5s",
      "      timeout: 5s",
      "      retries: 20",
    ],
    env: (lang): Record<string, string> =>
      lang === "java"
        ? {
            SPRING_DATASOURCE_URL: "jdbc:mysql://mysql:3306/app",
            SPRING_DATASOURCE_USERNAME: "app",
            SPRING_DATASOURCE_PASSWORD: "app",
          }
        : { DATABASE_URL: "mysql://app:app@mysql:3306/app" },
  },
  mongo: {
    volume: "mongo-data",
    yaml: [
      "  mongo:",
      "    image: mongo:7",
      "    volumes:",
      "      - mongo-data:/data/db",
      "    healthcheck:",
      `      test: ["CMD", "mongosh", "--quiet", "--eval", "db.adminCommand('ping')"]`,
      "      interval: 5s",
      "      timeout: 5s",
      "      retries: 10",
    ],
    env: (lang): Record<string, string> =>
      lang === "java"
        ? { SPRING_DATA_MONGODB_URI: "mongodb://mongo:27017/app" }
        : { MONGO_URL: "mongodb://mongo:27017/app", MONGODB_URI: "mongodb://mongo:27017/app" },
  },
  redis: {
    yaml: [
      "  redis:",
      "    image: redis:7-alpine",
      "    healthcheck:",
      '      test: ["CMD", "redis-cli", "ping"]',
      "      interval: 5s",
      "      timeout: 3s",
      "      retries: 10",
    ],
    env: (lang): Record<string, string> =>
      lang === "java" ? { SPRING_DATA_REDIS_HOST: "redis" } : { REDIS_URL: "redis://redis:6379" },
  },
  rabbitmq: {
    yaml: [
      "  rabbitmq:",
      "    image: rabbitmq:3-management-alpine",
      "    ports:",
      '      - "15672:15672"',
      "    healthcheck:",
      '      test: ["CMD", "rabbitmq-diagnostics", "-q", "ping"]',
      "      interval: 10s",
      "      timeout: 10s",
      "      retries: 10",
    ],
    env: (lang): Record<string, string> =>
      lang === "java"
        ? { SPRING_RABBITMQ_HOST: "rabbitmq" }
        : { AMQP_URL: "amqp://guest:guest@rabbitmq:5672", RABBITMQ_URL: "amqp://guest:guest@rabbitmq:5672" },
  },
};

export interface ComposeApp {
  name: string;
  /** Build context relative to the compose file, e.g. "." or "./api" */
  context: string;
  info: ProjectInfo;
  /** Env file relative to the compose file, if the project uses one */
  envFile?: string;
}

export function generateCompose(apps: ComposeApp[]): string {
  const infraUsed = ORDER.filter((s) => apps.some((a) => inferServices(a.info).includes(s)));
  const usedPorts = new Set<number>();
  const out: string[] = ["services:"];

  apps.forEach((app, i) => {
    let name = app.name;
    if ((ORDER as string[]).includes(name)) name = `${name}-app`;
    let host = app.info.port === 80 ? 8080 : app.info.port;
    while (usedPorts.has(host)) host++;
    usedPorts.add(host);

    const services = inferServices(app.info);
    if (i > 0) out.push("");
    out.push(`  ${name}:`, `    build: ${app.context}`, "    ports:", `      - "${host}:${app.info.port}"`);
    if (app.envFile) {
      out.push("    env_file:", `      - path: ${app.envFile}`, "        required: false");
    }
    const env = Object.assign({}, ...services.map((s) => INFRA[s].env(app.info.language)));
    if (Object.keys(env).length) {
      out.push("    environment:");
      for (const [k, v] of Object.entries(env)) out.push(`      ${k}: ${v}`);
    }
    if (services.length) {
      out.push("    depends_on:");
      for (const s of services) out.push(`      ${s}:`, "        condition: service_healthy");
    }
    out.push("    restart: unless-stopped");
  });

  for (const s of infraUsed) out.push("", ...INFRA[s].yaml);

  const volumes = infraUsed.map((s) => INFRA[s].volume).filter(Boolean);
  if (volumes.length) {
    out.push("", "volumes:");
    for (const v of volumes) out.push(`  ${v}:`);
  }
  return out.join("\n") + "\n";
}
