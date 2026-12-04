import { describe, expect, it } from "vitest";
import { generateDockerfile } from "../src/generate/dockerfile.js";
import { detectFiles } from "./helpers.js";

describe("node: generic app", () => {
  const info = detectFiles({
    "package.json": {
      scripts: { start: "node dist/index.js", build: "tsc" },
      dependencies: { express: "4" },
      devDependencies: { typescript: "5" },
      engines: { node: ">=18" },
    },
    "yarn.lock": "",
    "src/index.ts": "app.listen(process.env.PORT || 4000)",
  });

  it("detects framework, package manager, port and version", () => {
    expect(info).toMatchObject({ framework: "express", pm: "yarn", port: 4000, version: "24" });
  });

  it("uses exec-form node instead of the package manager", () => {
    expect(info.startCmd).toEqual(["node", "dist/index.js"]);
  });

  it("builds in a separate stage and prunes dev dependencies", () => {
    const d = generateDockerfile(info);
    expect(d).toContain("FROM node:24-alpine AS deps");
    expect(d).toContain("RUN yarn install --frozen-lockfile");
    expect(d).toContain("RUN npm run build");
    expect(d).toContain("RUN yarn install --production");
    expect(d).toContain("USER node");
  });
});

describe("node: versions", () => {
  it("keeps an exact engines major", () => {
    expect(detectFiles({ "package.json": { main: "a.js", engines: { node: "20.x" } }, "a.js": "" }).version).toBe("20");
  });
  it("prefers .nvmrc", () => {
    expect(detectFiles({ "package.json": { main: "a.js" }, "a.js": "", ".nvmrc": "v22.3.0" }).version).toBe("22");
  });
});

describe("node: pruning", () => {
  it("keeps dev deps when the start script needs one", () => {
    const info = detectFiles({
      "package.json": { scripts: { start: "tsx src/index.ts" }, devDependencies: { tsx: "4" } },
    });
    expect(info.prune).toBe(false);
    expect(generateDockerfile(info)).not.toContain("prune");
    expect(info.warnings.join()).toContain("tsx");
  });

  it("uses the right prune command for pnpm", () => {
    const info = detectFiles({ "package.json": { scripts: { start: "node a.js" } }, "pnpm-lock.yaml": "" });
    const d = generateDockerfile(info);
    expect(d).toContain("pnpm install --frozen-lockfile");
    expect(d).toContain("pnpm prune --prod");
  });

  it("skips pruning for yarn berry", () => {
    const info = detectFiles({ "package.json": { scripts: { start: "node a.js" } }, "yarn.lock": "", ".yarnrc.yml": "" });
    expect(info.pm).toBe("yarn-berry");
    expect(generateDockerfile(info)).toContain("yarn install --immutable");
  });
});

describe("node: frameworks", () => {
  it("next standalone copies only the standalone bundle", () => {
    const info = detectFiles({
      "package.json": { scripts: { build: "next build", start: "next start" }, dependencies: { next: "15" } },
      "next.config.mjs": 'export default { output: "standalone" }',
    });
    expect(info.nodeKind).toBe("next-standalone");
    const d = generateDockerfile(info);
    expect(d).toContain("/app/.next/standalone ./");
    expect(d).toContain('CMD ["node","server.js"]');
    expect(d).toContain("ENV HOSTNAME=0.0.0.0");
  });

  it("next without standalone warns and uses npm start", () => {
    const info = detectFiles({
      "package.json": { scripts: { build: "next build", start: "next start" }, dependencies: { next: "15" } },
    });
    expect(info.nodeKind).toBe("app");
    expect(info.startCmd).toEqual(["npm", "start"]);
    expect(info.warnings.join()).toContain("standalone");
  });

  it("nuxt runs the nitro output", () => {
    const info = detectFiles({ "package.json": { scripts: { build: "nuxt build" }, dependencies: { nuxt: "3" } } });
    const d = generateDockerfile(info);
    expect(d).toContain("COPY --from=build --chown=node:node /app/.output ./.output");
    expect(d).toContain('CMD ["node",".output/server/index.mjs"]');
  });

  it("sveltekit with adapter-node", () => {
    const info = detectFiles({
      "package.json": { scripts: { build: "vite build" }, devDependencies: { "@sveltejs/kit": "2", "@sveltejs/adapter-node": "5", vite: "6" } },
    });
    expect(info).toMatchObject({ nodeKind: "sveltekit-node", startCmd: ["node", "build"] });
    expect(info.warnings).toEqual([]);
  });

  it("sveltekit without adapter-node warns", () => {
    const info = detectFiles({
      "package.json": { scripts: { build: "vite build" }, devDependencies: { "@sveltejs/kit": "2", "@sveltejs/adapter-auto": "3" } },
    });
    expect(info.warnings.join()).toContain("adapter-node");
  });

  it("sveltekit adapter-static is served by nginx", () => {
    const info = detectFiles({
      "package.json": { scripts: { build: "vite build" }, devDependencies: { "@sveltejs/kit": "2", "@sveltejs/adapter-static": "3" } },
    });
    expect(info).toMatchObject({ nodeKind: "static", staticDir: "build" });
  });

  it("astro static vs node adapter", () => {
    const s = detectFiles({ "package.json": { scripts: { build: "astro build" }, dependencies: { astro: "5" } } });
    expect(s).toMatchObject({ nodeKind: "static", staticDir: "dist" });
    const n = detectFiles({
      "package.json": { scripts: { build: "astro build" }, dependencies: { astro: "5", "@astrojs/node": "9" } },
    });
    expect(n).toMatchObject({ nodeKind: "astro-node", port: 4321 });
  });

  it("vite SPA gets nginx with history fallback", () => {
    const info = detectFiles({ "package.json": { scripts: { build: "vite build" }, devDependencies: { vite: "6" } } });
    const d = generateDockerfile(info);
    expect(d).toContain("FROM nginx:1.27-alpine");
    expect(d).toContain("try_files $uri $uri/ /index.html");
    expect(d).toContain("COPY --from=build /app/dist /usr/share/nginx/html");
  });

  it("create-react-app uses build/", () => {
    const info = detectFiles({ "package.json": { scripts: { build: "react-scripts build" }, dependencies: { "react-scripts": "5" } } });
    expect(info.staticDir).toBe("build");
  });

  it("angular application builder outputs to /browser", () => {
    const info = detectFiles({
      "package.json": { scripts: { build: "ng build" }, dependencies: { "@angular/core": "19" } },
      "angular.json": {
        projects: { shop: { architect: { build: { builder: "@angular/build:application", options: { outputPath: "dist/shop" } } } } },
      },
    });
    expect(info.staticDir).toBe("dist/shop/browser");
  });

  it("nest prefers start:prod", () => {
    const info = detectFiles({
      "package.json": { scripts: { start: "nest start", "start:prod": "node dist/main" }, dependencies: { "@nestjs/core": "10" } },
    });
    expect(info.startCmd).toEqual(["npm", "run", "start:prod"]);
  });

  it("remix uses its start script", () => {
    const info = detectFiles({
      "package.json": { scripts: { build: "remix vite:build", start: "remix-serve ./build/server/index.js" }, dependencies: { "@remix-run/node": "2", "@remix-run/serve": "2" }, devDependencies: { vite: "6" } },
    });
    expect(info).toMatchObject({ framework: "remix", nodeKind: "app", startCmd: ["npm", "start"] });
  });
});

describe("node: weak projects", () => {
  it("a library without a start command is weak", () => {
    expect(detectFiles({ "package.json": { name: "lib", scripts: { test: "vitest" } } }).weak).toBe(true);
  });
});
