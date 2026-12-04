import type { ProjectInfo } from "../types.js";

const common = [
  ".git",
  ".gitignore",
  ".env",
  ".env.*",
  "!.env.example",
  "Dockerfile",
  ".dockerignore",
  "docker-compose.yml",
  "*.log",
  ".DS_Store",
  ".vscode",
  ".idea",
];

const perLang: Record<ProjectInfo["language"], string[]> = {
  node: [
    "node_modules",
    "dist",
    "build",
    "coverage",
    ".next",
    ".nuxt",
    ".output",
    ".svelte-kit",
    ".astro",
    ".turbo",
    ".cache",
  ],
  python: ["__pycache__", "*.py[cod]", ".venv", "venv", ".pytest_cache", ".mypy_cache", ".ruff_cache", "*.egg-info"],
  go: ["bin", "*.test", "*.out"],
  java: ["target", "build", ".gradle", "*.class", "out"],
};

export function generateDockerignore(p: ProjectInfo): string {
  return [...perLang[p.language], ...common].join("\n") + "\n";
}
