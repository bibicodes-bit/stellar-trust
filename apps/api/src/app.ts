import { agentInputSchema, agreementInputSchema, ASSETS, type AssetCode, NETWORK } from "@stellar-trust/shared";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import { agentDetail, createAgent, listAgents, runPurchase, syncAgent, getAgent } from "./agents.ts";
import { addEvidence, agreementDetail, createAgreement, getAgreement, listAgreements, requestApproval, syncAgreement } from "./agreements.ts";
import { aiConfigured, analyzeEvidence, chat, draftAgreement } from "./ai.ts";
import { createChallenge, createSession, sessionAddress } from "./auth.ts";
import type { Ctx } from "./context.ts";
import { codeSchema, emailSchema, removeEmail, sendCode, verifyCode } from "./email.ts";
import { HttpError } from "./errors.ts";
import { getProfile, profileSchema, profilesOf, saveProfile } from "./profiles.ts";
import { agents, auditEvents, evidence, paymentRequests, receipts, transactions } from "./schema.ts";
import { prepareAgentTx, prepareAgreementTx, submitTx } from "./transactions.ts";

type Env = { Variables: { address: string } };

async function body<T extends z.ZodType>(x: Context, schema: T): Promise<z.output<T>> {
  const r = schema.safeParse(await x.req.json().catch(() => null));
  if (!r.success) throw new HttpError(400, r.error.issues[0]?.message ?? "Invalid request");
  return r.data;
}

const milestoneIndex = z.number().int().min(0).max(9);

export function createApp(c: Ctx) {
  const app = new Hono<Env>().basePath("/api");
  app.use(secureHeaders());
  app.use(bodyLimit({ maxSize: 256 * 1024 }));
  app.onError((e, x) => {
    if (e instanceof HttpError) return x.json({ error: e.message }, e.status);
    console.error(e);
    return x.json({ error: "Something went wrong on our side. Try again" }, 500);
  });
  app.notFound((x) => x.json({ error: "Not found" }, 404));

  app.get("/config", (x) =>
    x.json({
      network: NETWORK,
      escrowId: c.config.escrowId,
      vaultWasmHash: c.config.vaultWasmHash,
      facilitator: c.config.facilitatorUrl,
      services: c.config.services,
      assets: ASSETS,
      email: { configured: Boolean(c.mail) },
      ai: { configured: aiConfigured(), model: c.config.aiModel },
    }),
  );

  app.post("/auth/challenge", async (x) => {
    const { address } = await body(x, z.object({ address: z.string() }));
    return x.json(await createChallenge(c.db, address));
  });
  app.post("/auth/session", async (x) => {
    const b = await body(x, z.object({ id: z.string(), signature: z.string().max(200) }));
    return x.json(await createSession(c.db, b.id, b.signature));
  });

  // Everything below needs a signed-in account.
  app.use(async (x, next) => {
    const address = await sessionAddress(c.db, x.req.header("authorization"));
    if (!address) throw new HttpError(401, "Sign in with your wallet to continue");
    x.set("address", address);
    await next();
  });

  app.get("/profile", async (x) => x.json(await getProfile(c.db, x.get("address"))));
  app.post("/profile", async (x) => {
    await saveProfile(c.db, x.get("address"), await body(x, profileSchema));
    return x.json(await getProfile(c.db, x.get("address")));
  });
  app.post("/profile/email", async (x) => {
    await sendCode(c, x.get("address"), (await body(x, emailSchema)).email);
    return x.json(await getProfile(c.db, x.get("address")));
  });
  app.post("/profile/email/verify", async (x) => {
    await verifyCode(c, x.get("address"), (await body(x, codeSchema)).code);
    return x.json(await getProfile(c.db, x.get("address")));
  });
  app.post("/profile/email/remove", async (x) => {
    await removeEmail(c.db, x.get("address"));
    return x.json(await getProfile(c.db, x.get("address")));
  });

  app.get("/agreements", async (x) => x.json(await listAgreements(c, x.get("address"))));
  app.post("/agreements", async (x) => {
    const input = await body(x, agreementInputSchema);
    return x.json({ id: await createAgreement(c, x.get("address"), input) }, 201);
  });
  app.get("/agreements/:id", async (x) => {
    // agreementDetail refuses anyone who is not a party.
    const a = await agreementDetail(c, x.get("address"), x.req.param("id"));
    return x.json({ ...a, profiles: await profilesOf(c.db, [a.buyer, a.seller, a.arbiter]) });
  });
  app.post("/agreements/:id/sync", async (x) => {
    const a = await getAgreement(c, x.get("address"), x.req.param("id"));
    await syncAgreement(c, a.id);
    return x.json({ ok: true });
  });
  app.post("/agreements/:id/tx", async (x) => {
    const b = await body(
      x,
      z.object({
        action: z.enum(["create", "fund", "cancel", "submit", "approve", "refund", "dispute", "resolve", "resolve_timeout"]),
        milestone: milestoneIndex.optional(),
        evidenceHash: z.string().regex(/^[0-9a-f]{64}$/).optional(),
        toSeller: z.string().optional(),
      }),
    );
    return x.json(await prepareAgreementTx(c, x.get("address"), x.req.param("id"), b.action, b));
  });
  app.post("/agreements/:id/evidence", async (x) => {
    const b = await body(
      x,
      z.object({
        milestoneIndex,
        title: z.string().trim().min(1, "Give the evidence a title").max(160),
        content: z.string().trim().min(1, "Add the document's text").max(50_000),
      }),
    );
    return x.json({ id: await addEvidence(c, x.get("address"), { ...b, agreementId: x.req.param("id") }) }, 201);
  });
  app.post("/agreements/:id/request-approval", async (x) => {
    const b = await body(x, z.object({ milestoneIndex }));
    await requestApproval(c, x.get("address"), x.req.param("id"), b.milestoneIndex);
    return x.json({ ok: true });
  });
  app.post("/agreements/:id/analyze", async (x) => {
    const b = await body(x, z.object({ milestoneIndex }));
    return x.json(await analyzeEvidence(c, x.get("address"), x.req.param("id"), b.milestoneIndex));
  });

  app.get("/agents", async (x) => x.json(await listAgents(c, x.get("address"))));
  app.post("/agents", async (x) => {
    const input = await body(x, agentInputSchema);
    return x.json({ id: await createAgent(c, x.get("address"), input) }, 201);
  });
  app.get("/agents/:id", async (x) => x.json(await agentDetail(c, x.get("address"), x.req.param("id"))));
  app.post("/agents/:id/sync", async (x) => {
    await getAgent(c, x.get("address"), x.req.param("id"));
    await syncAgent(c, x.req.param("id"));
    return x.json({ ok: true });
  });
  app.post("/agents/:id/tx", async (x) => {
    const b = await body(
      x,
      z.object({
        action: z.enum(["deploy", "freeze", "unfreeze", "set_policy", "withdraw"]),
        amount: z.string().optional(),
        maxPerPayment: z.string().optional(),
        budget: z.string().optional(),
        expiresAt: z.iso.datetime().optional(),
      }),
    );
    return x.json(await prepareAgentTx(c, x.get("address"), x.req.param("id"), b.action, b));
  });
  app.post("/agents/:id/purchase", async (x) => {
    const b = await body(x, z.object({ serviceId: z.string(), evidenceId: z.string() }));
    return x.json(await runPurchase(c, x.get("address"), x.req.param("id"), b));
  });

  app.post("/tx/:id/submit", async (x) => {
    const b = await body(x, z.object({ signedXdr: z.string().max(200_000) }));
    return x.json(await submitTx(c, x.get("address"), x.req.param("id"), b.signedXdr));
  });

  app.get("/balances", async (x) => {
    const codes = Object.keys(ASSETS) as AssetCode[];
    const found = await Promise.all(codes.map((a) => c.chain.balance(a, x.get("address"))));
    return x.json(Object.fromEntries(codes.map((a, i) => [a, found[i]!.toString()])));
  });

  /** Agreements and agents this person may see, for the cross-cutting lists. */
  async function scope(who: string) {
    const [mine, own] = await Promise.all([listAgreements(c, who), listAgents(c, who)]);
    return { mine, own, agreementIds: mine.map((a) => a.id), agentIds: own.map((a) => a.id) };
  }

  async function payments(who: string) {
    const s = await scope(who);
    const [txs, buys] = await Promise.all([
      c.db
        .select()
        .from(transactions)
        .where(or(eq(transactions.signer, who), inArray(transactions.agreementId, s.agreementIds)))
        .orderBy(desc(transactions.createdAt))
        .limit(200),
      c.db
        .select({ request: paymentRequests, receipt: receipts, agentName: agents.name })
        .from(paymentRequests)
        .innerJoin(agents, eq(agents.id, paymentRequests.agentId))
        .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
        .where(or(inArray(paymentRequests.agentId, s.agentIds), inArray(paymentRequests.agreementId, s.agreementIds)))
        .orderBy(desc(paymentRequests.createdAt))
        .limit(200),
    ]);
    return { transactions: txs, purchases: buys };
  }

  app.get("/payments", async (x) => x.json(await payments(x.get("address"))));
  app.get("/overview", async (x) => {
    const who = x.get("address");
    const [s, p] = await Promise.all([scope(who), payments(who)]);
    return x.json({ agreements: s.mine, agents: s.own, ...p });
  });
  app.get("/evidence", async (x) => {
    const s = await scope(x.get("address"));
    return x.json(
      await c.db.select().from(evidence).where(inArray(evidence.agreementId, s.agreementIds)).orderBy(desc(evidence.createdAt)),
    );
  });
  app.get("/activity", async (x) => {
    const who = x.get("address");
    const s = await scope(who);
    return x.json(
      await c.db
        .select()
        .from(auditEvents)
        .where(
          or(
            and(eq(auditEvents.actor, who)),
            inArray(auditEvents.agreementId, s.agreementIds),
            inArray(auditEvents.agentId, s.agentIds),
          ),
        )
        .orderBy(desc(auditEvents.id))
        .limit(200),
    );
  });

  app.post("/ai/draft", async (x) => {
    const b = await body(x, z.object({ prompt: z.string().trim().min(5, "Describe the agreement").max(4000) }));
    return x.json(await draftAgreement(c, b.prompt));
  });
  app.post("/ai/chat", async (x) => {
    const b = await body(
      x,
      z.object({
        messages: z
          .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(8000) }))
          .min(1)
          .max(40)
          .refine((m) => m[0]!.role === "user" && m.at(-1)!.role === "user", "The conversation must start and end with you"),
      }),
    );
    return x.json(await chat(c, x.get("address"), b.messages));
  });

  return app;
}
