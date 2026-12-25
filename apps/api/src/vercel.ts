/**
 * The entry point on Vercel, where the API and the demo paid service share one
 * function. `npm start` uses index.ts instead. Built by scripts/build-vercel.mjs.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { waitUntil } from "@vercel/functions";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { createService } from "../../paid-service/src/app.ts";
import { createApp } from "./app.ts";
import { Chain } from "./chain.ts";
import { loadConfig } from "./config.ts";
import { createContext } from "./context.ts";
import { openDb } from "./db.ts";
import { smtpMailer } from "./mail.ts";
import { reconcile } from "./transactions.ts";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required on Vercel`);
  return v;
}

// Without a database, every instance would keep its own records and lose them.
required("DATABASE_URL");
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
if (host) process.env.VERIFICATION_SERVICE_URL ||= `https://${host}/api/verify-document`;

const config = loadConfig();
const service = createService({
  payTo: config.services[0]!.payTo,
  prices: { USDC: process.env.SERVICE_PRICE_USDC || "0.10", XLM: process.env.SERVICE_PRICE_XLM || "1" },
  facilitator: new HTTPFacilitatorClient({ url: config.facilitatorUrl }),
  // Every instance must sign reports with the same key.
  reportKey: Keypair.fromSecret(required("SERVICE_REPORT_SECRET")),
});
const db = await openDb({ url: config.databaseUrl });
const ctx = createContext(db, new Chain(config.rpcUrl), config, smtpMailer());
const app = createApp(ctx);

// There is no timer between requests, so requests settle what is still pending.
let checked = 0;
function settlePending() {
  if (Date.now() - checked < 15_000) return;
  checked = Date.now();
  waitUntil(reconcile(ctx).catch((e) => console.error("Reconcile failed:", e)));
}

export default {
  fetch(request: Request) {
    if (new URL(request.url).pathname === "/api/verify-document") return service.fetch(request);
    settlePending();
    return app.fetch(request);
  },
};
