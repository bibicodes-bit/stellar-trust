import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createApp } from "./app.ts";
import { Chain } from "./chain.ts";
import { loadConfig } from "./config.ts";
import { createContext } from "./context.ts";
import { openDb } from "./db.ts";
import { smtpMailer } from "./mail.ts";
import { reconcile } from "./transactions.ts";

const config = loadConfig();
const db = await openDb({ url: config.databaseUrl, dataDir: config.dataDir });
const ctx = createContext(db, new Chain(config.rpcUrl), config, smtpMailer());

const root = new Hono();
root.route("/", createApp(ctx));
if (existsSync(config.webDist)) {
  // Files in /assets have a new name in every build, so they can be kept. Pages must be checked each time.
  root.use(async (x, next) => {
    await next();
    if (x.req.path.startsWith("/api/")) return;
    x.header("Cache-Control", x.res.ok && x.req.path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
  });
  root.use(serveStatic({ root: config.webDist }));
  root.get("/assets/*", (x) => x.notFound());
  root.get("*", async (x) => x.html(await readFile(join(config.webDist, "index.html"), "utf8")));
}

setInterval(() => void reconcile(ctx).catch((e) => console.error("Reconcile failed:", e)), 15_000).unref();

serve({ fetch: root.fetch, port: config.port, hostname: config.host }, () =>
  console.log(`Stellar Trust on http://localhost:${config.port}`),
);
