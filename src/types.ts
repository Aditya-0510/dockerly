export type Language = "node" | "python" | "go" | "java";

export type NodePM = "npm" | "yarn" | "yarn-berry" | "pnpm";
export type PyDeps = "requirements" | "pyproject" | "poetry" | "uv" | "pipfile";

/**
 * How a Node project is packaged:
 * - app:        generic server started with `start` script / entry file
 * - static:     build output served by nginx
 * - next-standalone / nuxt / sveltekit-node / astro-node: framework-specific server bundles
 */
export type NodeKind =
  | "app"
  | "static"
  | "next-standalone"
  | "nuxt"
  | "sveltekit-node"
  | "astro-node";

export interface ProjectInfo {
  language: Language;
  framework?: string;
  /** Runtime version (major for node/java, major.minor for python/go) */
  version: string;
  port: number;
  /** Exec-form start command, e.g. ["node", "server.js"] */
  startCmd: string[];
  /** Raw dependency names, used for service inference */
  deps: string[];
  /** Human-readable hints printed after detection */
  warnings: string[];
  /** True when the project looks like a library / has nothing to run */
  weak?: boolean;
  /** Extra ENV lines for the runtime image */
  env?: Record<string, string>;

  // Node
  pm?: NodePM;
  nodeKind?: NodeKind;
  buildCmd?: string;
  /** Directory holding static output (static kind) */
  staticDir?: string;
  /** Whether dev dependencies can be pruned for the runtime image */
  prune?: boolean;

  // Python
  pyDeps?: PyDeps;
  /** Extra packages needed to run the start command but missing from deps */
  pyExtra?: string[];
  /** PEP 621 dependency specifiers, for pyproject projects without a lock file */
  pyRequirements?: string[];

  // Go
  goMain?: string;

  // Java
  buildTool?: "maven" | "gradle";
  wrapper?: boolean;
}

export type ServiceName = "postgres" | "mysql" | "mongo" | "redis" | "rabbitmq";

export interface GenerateOptions {
  /** HTTP path for HEALTHCHECK; undefined disables it */
  healthcheck?: string;
}
