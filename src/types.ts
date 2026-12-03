export type Language = "node" | "python" | "go";

export interface ProjectInfo {
  language: Language;
  framework?: string;
  /** Runtime version (major for node, major.minor for python/go) */
  version: string;
  /** Node package manager */
  pm?: "npm" | "yarn" | "pnpm";
  port: number;
  /** Command as an exec-form array, e.g. ["node", "server.js"] */
  startCmd: string[];
  /** Optional build command (shell form) */
  buildCmd?: string;
  /** Python dependency file kind */
  pyDeps?: "requirements" | "pyproject" | "pipfile" | "none";
  /** Go main package path, e.g. ./cmd/app */
  goMain?: string;
  /** Raw dependency names, used for service inference */
  deps: string[];
}

export type ServiceName = "postgres" | "mysql" | "mongo" | "redis";
