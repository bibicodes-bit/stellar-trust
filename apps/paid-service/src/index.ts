import { serve } from "@hono/node-server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { HTTPFacilitatorClient } from "@x402/core/server";
import deployment from "../../../deployments/testnet.json" with { type: "json" };
import { createService } from "./app.ts";

const payTo = process.env.SERVICE_PAY_TO || deployment.servicePayTo;
if (!StrKey.isValidEd25519PublicKey(payTo)) throw new Error("SERVICE_PAY_TO must be a Stellar account (G...)");

const url = process.env.FACILITATOR_URL || "https://www.x402.org/facilitator";
const key = process.env.FACILITATOR_API_KEY;
const auth: Record<string, string> = key ? { Authorization: `Bearer ${key}` } : {};

const app = createService({
  payTo,
  prices: { USDC: process.env.SERVICE_PRICE_USDC || "0.10", XLM: process.env.SERVICE_PRICE_XLM || "1" },
  facilitator: new HTTPFacilitatorClient({
    url,
    createAuthHeaders: async () => ({ verify: auth, settle: auth, supported: auth }),
  }),
  reportKey: process.env.SERVICE_REPORT_SECRET ? Keypair.fromSecret(process.env.SERVICE_REPORT_SECRET) : Keypair.random(),
});

const port = Number(process.env.SERVICE_PORT || 4021);
serve({ fetch: app.fetch, port, hostname: process.env.HOST || "127.0.0.1" }, () =>
  console.log(`Paid service on http://localhost:${port} (facilitator ${url})`),
);
