import type { ProjectInfo } from "../types.js";

const common = [
  ".git",
  ".gitignore",
  ".env",
  ".env.*",
  "Dockerfile",
  ".dockerignore",
  "docker-compose.yml",
  "*.log",
  ".vscode",
  ".idea",
  "README.md",
];

const perLang = {
  node: ["node_modules", "npm-debug.log", "dist", "build", ".next", "coverage"],
  python: ["__pycache__", "*.pyc", ".venv", "venv", ".pytest_cache", ".mypy_cache"],
  go: ["bin", "vendor", "*.test", "*.out"],
} as const;

export function generateDockerignore(p: ProjectInfo): string {
  return [...perLang[p.language], ...common].join("\n") + "\n";
}
