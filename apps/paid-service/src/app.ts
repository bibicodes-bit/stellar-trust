import { createHash, randomUUID } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import type { FacilitatorClient } from "@x402/core/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/hono";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import { ASSETS, canonicalJson, NETWORK, toUnits } from "@stellar-trust/shared";
import { Hono } from "hono";
import { z } from "zod";
import { verifyDocument } from "./verify.ts";

export interface ServiceConfig {
  payTo: string;
  prices: { USDC: string; XLM: string };
  facilitator: FacilitatorClient;
  /** Signs reports, so a stored report can be checked later. */
  reportKey: Keypair;
}

const bodySchema = z.object({ document: z.string().min(1).max(50_000) });

export function createService(c: ServiceConfig) {
  const app = new Hono();
  const service = {
    id: "document-verification",
    name: "Document Verification",
    description: "Checks a trade document's arithmetic, dates and standard check digits.",
    demo: true,
    path: "/api/verify-document",
    network: NETWORK,
    payTo: c.payTo,
    prices: c.prices,
    reportKey: c.reportKey.publicKey(),
  };
  app.get("/", (x) => x.json(service));

  const offer = (asset: "USDC" | "XLM") => ({
    scheme: "exact" as const,
    network: NETWORK as `${string}:${string}`,
    payTo: c.payTo,
    price: { asset: ASSETS[asset].contract, amount: toUnits(c.prices[asset]).toString() },
    maxTimeoutSeconds: 60,
  });
  app.use(
    paymentMiddleware(
      {
        "POST /api/verify-document": {
          accepts: [offer("USDC"), offer("XLM")],
          description: service.description,
          mimeType: "application/json",
        },
      },
      new x402ResourceServer(c.facilitator).register(NETWORK, new ExactStellarScheme()),
    ),
  );

  // Runs only after the facilitator verified the payment. The middleware then
  // settles it, and withholds this response if settlement fails. An error
  // status here means the payment is never settled.
  app.post("/api/verify-document", async (x) => {
    const body = bodySchema.safeParse(await x.req.json().catch(() => null));
    if (!body.success) return x.json({ error: "Send { document: string }" }, 400);
    const report = {
      id: randomUUID(),
      service: service.id,
      issuedAt: new Date().toISOString(),
      documentSha256: createHash("sha256").update(body.data.document).digest("hex"),
      ...verifyDocument(body.data.document),
    };
    const signature = Buffer.from(c.reportKey.sign(Buffer.from(canonicalJson(report)))).toString("base64");
    return x.json({ report, signature, signer: c.reportKey.publicKey() });
  });
  return app;
}
