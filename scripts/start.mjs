// One command for the whole demo: paid service, API and web app.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
process.chdir(root);
const dev = process.argv.includes("--dev");
if (existsSync(".env")) process.loadEnvFile(".env");

const node = (args) => [process.execPath, args];
const vite = ["node_modules/vite/bin/vite.js"];
if (!dev && !existsSync("apps/web/dist/index.html")) {
  console.log("Building the web app (first run only)...");
  const r = spawnSync(process.execPath, ["../../node_modules/vite/bin/vite.js", "build"], { cwd: "apps/web", stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const run = [
  node(["--import", "tsx", "apps/paid-service/src/index.ts"]),
  node(["--import", "tsx", "apps/api/src/index.ts"]),
  ...(dev ? [node([...vite, "apps/web", "--config", "apps/web/vite.config.ts"])] : []),
];
const children = run.map(([cmd, args]) => spawn(cmd, args, { stdio: "inherit" }));
let stopping = false;
const stop = (code) => {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill();
  process.exitCode = code;
};
for (const c of children) c.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
