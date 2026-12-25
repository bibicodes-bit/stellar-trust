// Writes .vercel/output for `vercel deploy --prebuilt`: the web app as static
// files and one function for /api. Only that folder is uploaded.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const out = ".vercel/output";
const fn = `${out}/functions/api.func`;
const json = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2));

rmSync(out, { recursive: true, force: true });
const web = spawnSync(process.execPath, ["../../node_modules/vite/bin/vite.js", "build"], { cwd: "apps/web", stdio: "inherit" });
if (web.status !== 0) process.exit(web.status ?? 1);
mkdirSync(fn, { recursive: true });
cpSync("apps/web/dist", `${out}/static`, { recursive: true });

await build({
  entryPoints: ["apps/api/src/vercel.ts"],
  outfile: `${fn}/index.mjs`,
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  // Only used without DATABASE_URL, which Vercel requires.
  external: ["@electric-sql/pglite", "drizzle-orm/pglite"],
  // Some packages still call require() for Node's own modules.
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
json(`${fn}/package.json`, { type: "module" });
json(`${fn}/.vc-config.json`, {
  runtime: "nodejs22.x",
  handler: "index.mjs",
  launcherType: "Nodejs",
  shouldAddHelpers: false,
  supportsResponseStreaming: true,
  maxDuration: 60,
});
json(`${out}/config.json`, {
  version: 3,
  routes: [
    { src: "/assets/(.*)", headers: { "cache-control": "public, max-age=31536000, immutable" }, continue: true },
    { src: "/api/(.*)", dest: "/api" },
    { handle: "filesystem" },
    { src: "/assets/(.*)", status: 404 },
    { src: "/(.*)", headers: { "cache-control": "no-cache" }, dest: "/index.html" },
  ],
});
console.log("Ready: vercel deploy --prebuilt --prod");
