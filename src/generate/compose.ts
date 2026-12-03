import type { ProjectInfo, ServiceName } from "../types.js";

const SERVICE_DEPS: Record<ServiceName, RegExp> = {
  postgres: /^(pg|postgres|pg-promise|typeorm-pg|psycopg2(-binary)?|psycopg|asyncpg|github\.com\/lib\/pq|github\.com\/jackc\/pgx.*)$/,
  mysql: /^(mysql2?|mysqlclient|pymysql|github\.com\/go-sql-driver\/mysql)$/,
  mongo: /^(mongoose|mongodb|pymongo|motor|go\.mongodb\.org\/mongo-driver)$/,
  redis: /^(redis|ioredis|aioredis|github\.com\/redis\/go-redis.*|github\.com\/go-redis\/redis.*)$/,
};

export function inferServices(p: ProjectInfo): ServiceName[] {
  return (Object.keys(SERVICE_DEPS) as ServiceName[]).filter((s) =>
    p.deps.some((d) => SERVICE_DEPS[s].test(d)),
  );
}

const SERVICE_YAML: Record<ServiceName, { env: string; yaml: string[]; volume: string }> = {
  postgres: {
    env: "DATABASE_URL=postgres://app:app@postgres:5432/app",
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
    ],
  },
  mysql: {
    env: "DATABASE_URL=mysql://app:app@mysql:3306/app",
    volume: "mysql-data",
    yaml: [
      "  mysql:",
      "    image: mysql:8",
      "    environment:",
      "      MYSQL_USER: app",
      "      MYSQL_PASSWORD: app",
      "      MYSQL_DATABASE: app",
      "      MYSQL_ROOT_PASSWORD: root",
      "    volumes:",
      "      - mysql-data:/var/lib/mysql",
    ],
  },
  mongo: {
    env: "MONGO_URL=mongodb://mongo:27017/app",
    volume: "mongo-data",
    yaml: ["  mongo:", "    image: mongo:7", "    volumes:", "      - mongo-data:/data/db"],
  },
  redis: {
    env: "REDIS_URL=redis://redis:6379",
    volume: "",
    yaml: ["  redis:", "    image: redis:7-alpine"],
  },
};

export function generateCompose(p: ProjectInfo): string {
  const services = inferServices(p);
  const lines = [
    "services:",
    "  app:",
    "    build: .",
    "    ports:",
    `      - "${p.port}:${p.port}"`,
  ];
  if (services.length) {
    lines.push("    environment:");
    for (const s of services) lines.push(`      - ${SERVICE_YAML[s].env}`);
    lines.push("    depends_on:");
    for (const s of services) lines.push(`      - ${s}`);
  }
  for (const s of services) lines.push("", ...SERVICE_YAML[s].yaml);
  const volumes = services.map((s) => SERVICE_YAML[s].volume).filter(Boolean);
  if (volumes.length) {
    lines.push("", "volumes:");
    for (const v of volumes) lines.push(`  ${v}:`);
  }
  return lines.join("\n") + "\n";
}
