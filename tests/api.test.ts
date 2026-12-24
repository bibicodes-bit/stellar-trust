import { Account, hash, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { ASSETS, NETWORK, sha256Hex, toUnits } from "@stellar-trust/shared";
import type { PurchaseOptions, PurchaseResult } from "@stellar-trust/agent";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runPurchase } from "../apps/api/src/agents.ts";
import { assistantTools } from "../apps/api/src/ai.ts";
import { createApp } from "../apps/api/src/app.ts";
import type { Chain } from "../apps/api/src/chain.ts";
import { createContext, type Ctx } from "../apps/api/src/context.ts";
import { openDb } from "../apps/api/src/db.ts";
import type { Mail } from "../apps/api/src/mail.ts";
import { agents, agreements, emailCodes, evidence, milestones, paymentRequests, profileEmails } from "../apps/api/src/schema.ts";

/** Real database, routes and policy. Only the network is replaced. */
const service = { id: "document-verification", name: "Document Verification", description: "", url: "http://service.test", payTo: Keypair.random().publicKey() };
const [buyer, seller, arbiter, stranger] = [0, 0, 0, 0].map(() => Keypair.random()) as [Keypair, Keypair, Keypair, Keypair];
const VAULT = ASSETS.USDC.contract; // any valid contract address
const vault = { spent: 0n, budget: toUnits("20"), maxPerPayment: toUnits("5"), expiresAt: 0, frozen: false, recipients: [service.payTo] };
let balance = 0n;
const chain = {
  vault: async () => ({ ...vault }),
  balance: async () => balance,
  wait: async () => ({ status: "confirmed", ledger: 7 }),
  submit: vi.fn(async () => ({ status: "confirmed", ledger: 7, returnValue: 9n })),
  agreement: async () => ({ status: "created", milestones: [{ status: "pending" }] }),
  call: vi.fn(() => Operation.bumpSequence({ bumpTo: "1" })),
  parse: (x: string) => TransactionBuilder.fromXdr(x, Networks.TESTNET),
  prepare: async (source: string, op: any) => {
    const tx = new TransactionBuilder(new Account(source, String(Math.floor(Math.random() * 1e9))), { fee: "100", networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(60).build();
    return { xdr: tx.toXdr(), hash: Buffer.from(tx.hash()).toString("hex") };
  },
};
let c: Ctx;
let app: ReturnType<typeof createApp>;
const tokens = new Map<Keypair, string>();

async function http(who: Keypair | null, path: string, body?: unknown) {
  const r = await app.request(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(who ? { authorization: `Bearer ${tokens.get(who)}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as any };
}
async function login(k: Keypair, signer = k) {
  const ch = await http(null, "/auth/challenge", { address: k.publicKey() });
  const signature = Buffer.from(signer.sign(hash(new TextEncoder().encode(`Stellar Signed Message:\n${ch.body.message}`)))).toString("base64");
  const body = { id: ch.body.id, signature };
  return { body, res: await http(null, "/auth/session", body) };
}

const later = new Date(Date.now() + 86_400_000).toISOString();
const input = () => ({
  title: "Solar", seller: seller.publicKey(), arbiter: arbiter.publicKey(), asset: "XLM", total: "700",
  milestones: [{ title: "Production", condition: "Reviewed", amount: "700", deadline: later }],
});

beforeAll(async () => {
  const db = await openDb({});
  c = createContext(db, chain as unknown as Chain, {
    port: 0, host: "", rpcUrl: "http://rpc.test", facilitatorUrl: "http://facilitator.test", escrowId: VAULT, vaultWasmHash: "00", agentSeed: "test", dataDir: "", webDist: "", ai: { provider: "rules", model: "" }, services: [service],
  });
  app = createApp(c);
  for (const k of [buyer, seller, arbiter, stranger]) tokens.set(k, (await login(k)).res.body.token);
});

describe("sign-in", () => {
  it("rejects a signature from another key, and reuse of a challenge", async () => {
    expect((await login(buyer, stranger)).res.status).toBe(401);
    const ok = await login(buyer);
    expect(ok.res.status).toBe(200);
    expect((await http(null, "/auth/session", ok.body)).status).toBe(401);
  });
  it("requires a session", async () => expect((await http(null, "/agreements")).status).toBe(401));
});

describe("profile", () => {
  const me = { name: "Ada Obi", business: "Obi Solar" };
  it("saves only the signed-in person's own profile", async () => {
    expect((await http(null, "/profile")).status).toBe(401);
    expect((await http(seller, "/profile")).body).toMatchObject({ name: "", business: "" });
    expect((await http(seller, "/profile", { ...me, address: buyer.publicKey() })).body).toMatchObject(me);
    expect((await http(seller, "/profile")).body).toMatchObject(me);
    expect((await http(buyer, "/profile")).body.name).toBe("");
    expect((await http(seller, "/profile", { ...me, business: "" })).body.business).toBe("");
    await http(seller, "/profile", me);
  });
  it("rejects long names and hidden characters", async () => {
    expect((await http(seller, "/profile", { ...me, name: "a".repeat(61) })).status).toBe(400);
    expect((await http(seller, "/profile", { ...me, name: "Ada\u202eibO" })).status).toBe(400);
    expect((await http(seller, "/profile", { ...me, name: "Ada\nObi" })).status).toBe(400);
  });
  it("shows profiles only to people in the same agreement", async () => {
    const { id } = (await http(buyer, "/agreements", input())).body;
    expect((await http(buyer, `/agreements/${id}`)).body.profiles).toEqual({ [seller.publicKey()]: { ...me, email: null } });
    expect((await http(stranger, `/agreements/${id}`)).body.profiles).toBeUndefined();
  });
});

describe("email verification", () => {
  const inbox: Mail[] = [];
  const lastCode = () => inbox.at(-1)!.text.match(/\b\d{6}\b/)![0];
  const other = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");
  const age = (ms: number) => c.db.update(emailCodes).set({ createdAt: new Date(Date.now() - ms) });
  const send = (who: Keypair, email: string) => http(who, "/profile/email", { email });
  const verify = (who: Keypair, code: string) => http(who, "/profile/email/verify", { code });
  beforeEach(async () => {
    inbox.length = 0;
    c.mail = async (m) => void inbox.push(m);
    await c.db.delete(emailCodes);
    await c.db.delete(profileEmails);
  });

  it("says so when no email account is set up", async () => {
    c.mail = undefined;
    expect((await send(seller, "ada@example.com")).status).toBe(503);
    expect((await http(seller, "/profile")).body).toMatchObject({ email: null, pendingEmail: null });
  });
  it("shows an email to partners only after the right code, which works once", async () => {
    const { id } = (await http(buyer, "/agreements", input())).body;
    const seen = async () => (await http(buyer, `/agreements/${id}`)).body.profiles[seller.publicKey()].email;
    expect((await send(seller, " Ada@Example.com ")).body).toMatchObject({ email: null, pendingEmail: "ada@example.com" });
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.to).toBe("ada@example.com");
    expect((await verify(seller, other(lastCode()))).status).toBe(400);
    expect((await verify(buyer, lastCode())).status).toBe(400);
    expect(await seen()).toBeNull();
    expect((await verify(seller, lastCode())).body).toMatchObject({ email: "ada@example.com", pendingEmail: null });
    expect(await seen()).toBe("ada@example.com");
    expect((await verify(seller, lastCode())).status).toBe(400);
    expect((await http(seller, "/profile/email/remove", {})).body.email).toBeNull();
    expect(await seen()).toBeNull();
  });
  it("stops guessing after five tries, even in parallel, and refuses old codes", async () => {
    await send(seller, "ada@example.com");
    const code = lastCode();
    await Promise.all(Array.from({ length: 5 }, () => verify(seller, other(code))));
    expect((await verify(seller, code)).status).toBe(400);
    await age(2 * 60_000);
    await send(seller, "ada@example.com");
    await c.db.update(emailCodes).set({ expiresAt: new Date(Date.now() - 1) });
    expect((await verify(seller, lastCode())).status).toBe(400);
  });
  it("limits how often codes go to one account and one inbox", async () => {
    expect((await send(seller, "not an email")).status).toBe(400);
    expect((await send(seller, "a@example.com\nBcc: b@example.com")).status).toBe(400);
    for (let i = 0; i < 5; i++) {
      expect((await send(seller, "ada@example.com")).status).toBe(200);
      expect((await send(seller, "ada@example.com")).status).toBe(429);
      await age(2 * 60_000);
    }
    expect((await send(seller, "new@example.com")).status).toBe(429);
    expect((await send(stranger, "ada@example.com")).status).toBe(429);
    expect(inbox).toHaveLength(5);
  });
  it("does not leave a code waiting when sending fails", async () => {
    c.mail = async () => { throw new Error("down"); };
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    expect((await send(seller, "ada@example.com")).status).toBe(502);
    expect((await http(seller, "/profile")).body.pendingEmail).toBeNull();
  });
});

describe("agreements", () => {
  it("rejects totals that do not match and buyers who are also the seller", async () => {
    expect((await http(buyer, "/agreements", { ...input(), total: "800" })).body.error).toContain("add up to 700");
    expect((await http(seller, "/agreements", input())).status).toBe(400);
  });

  it("keeps roles and private drafts apart", async () => {
    const { id } = (await http(buyer, "/agreements", input())).body;
    expect((await http(stranger, `/agreements/${id}`)).status).toBe(404);
    expect((await http(seller, `/agreements/${id}`)).status).toBe(404);
    await c.db.update(agreements).set({ chainId: 1, status: "funded" }).where(eq(agreements.id, id));
    expect((await http(seller, `/agreements/${id}/tx`, { action: "approve", milestone: 0, evidenceHash: "0".repeat(64) })).status).toBe(403);
    expect((await http(buyer, `/agreements/${id}/tx`, { action: "resolve", milestone: 0, toSeller: "1" })).status).toBe(403);
    expect((await http(buyer, `/agreements/${id}/evidence`, { milestoneIndex: 0, title: "t", content: "c" })).status).toBe(403);
    expect((await http(arbiter, `/agreements/${id}/tx`, { action: "resolve", milestone: 0, toSeller: "701" })).status).toBe(400);
  });

  it("blocks approval when stored evidence differs from the on-chain hash", async () => {
    const { id } = (await http(buyer, "/agreements", input())).body;
    await c.db.update(agreements).set({ chainId: 1, status: "funded" }).where(eq(agreements.id, id));
    await http(seller, `/agreements/${id}/evidence`, { milestoneIndex: 0, title: "t", content: "first" });
    const h = (await http(buyer, `/agreements/${id}`)).body.milestones[0].currentEvidenceHash;
    await c.db.update(milestones).set({ status: "submitted", evidenceHash: h }).where(eq(milestones.agreementId, id));
    const approve = () => http(buyer, `/agreements/${id}/tx`, { action: "approve", milestone: 0, evidenceHash: h });
    expect((await approve()).status).toBe(200);
    await http(seller, `/agreements/${id}/evidence`, { milestoneIndex: 0, title: "t", content: "added later" });
    expect((await approve()).status).toBe(409);
  });
});

describe("signing", () => {
  const prepare = async () => {
    const { id } = (await http(buyer, "/agreements", input())).body;
    return { id, tx: (await http(buyer, `/agreements/${id}/tx`, { action: "create" })).body };
  };
  const sign = (xdr: string, k: Keypair) => {
    const t = TransactionBuilder.fromXdr(xdr, Networks.TESTNET);
    t.sign(k);
    return t.toXdr();
  };
  beforeEach(() => chain.submit.mockClear());

  it("submits the prepared transaction once", async () => {
    const { id, tx } = await prepare();
    const signedXdr = sign(tx.xdr, buyer);
    expect((await http(seller, `/tx/${tx.id}/submit`, { signedXdr })).status).toBe(404);
    expect((await http(buyer, `/tx/${tx.id}/submit`, { signedXdr })).body.status).toBe("confirmed");
    expect((await http(buyer, `/tx/${tx.id}/submit`, { signedXdr })).status).toBe(409);
    expect(chain.submit).toHaveBeenCalledTimes(1);
    expect((await http(buyer, `/agreements/${id}`)).body.chainId).toBe(9);
  });
  it("refuses a different transaction, a wrong signer and an unsigned one", async () => {
    const [a, b] = [await prepare(), await prepare()];
    expect((await http(buyer, `/tx/${a.tx.id}/submit`, { signedXdr: sign(b.tx.xdr, buyer) })).status).toBe(400);
    expect((await http(buyer, `/tx/${a.tx.id}/submit`, { signedXdr: sign(a.tx.xdr, stranger) })).status).toBe(400);
    expect((await http(buyer, `/tx/${a.tx.id}/submit`, { signedXdr: a.tx.xdr })).status).toBe(400);
    expect(chain.submit).not.toHaveBeenCalled();
  });
});

describe("agent payments", () => {
  let agentId = "";
  let evidenceId = "";
  const price = { amount: "10000000", payTo: service.payTo, asset: ASSETS.XLM.contract, network: NETWORK };
  /** Stands in for the x402 exchange and honours the authorize decision. */
  const buyer402 = (offer: Partial<typeof price> = {}, after?: () => PurchaseResult) =>
    vi.fn(async (o: PurchaseOptions): Promise<PurchaseResult> => {
      const requirement = { scheme: "exact", maxTimeoutSeconds: 60, extra: {}, ...price, ...offer } as any;
      const paymentRequired = { x402Version: 2, accepts: [requirement] } as any;
      if (!(await o.authorize(requirement))) return { status: "rejected", paymentRequired };
      if (after) return after();
      vault.spent += BigInt(requirement.amount);
      const document = (o.body as { document: string }).document;
      return { status: "paid", paymentRequired, requirement, settlement: { success: true, transaction: crypto.randomUUID(), network: NETWORK, payer: VAULT }, body: { report: { documentSha256: sha256Hex(document) } } };
    });
  const go = (buy = buyer402(), who = buyer) => runPurchase(c, who.publicKey(), agentId, { serviceId: service.id, evidenceId }, "person", buy);
  const failed = (r: Awaited<ReturnType<typeof go>>) => r.request.checks.filter((x) => !x.passed).map((x) => x.id);

  beforeEach(async () => {
    Object.assign(vault, { spent: 0n, frozen: false, expiresAt: Math.floor(Date.now() / 1000) + 1000, maxPerPayment: toUnits("5"), budget: toUnits("20"), recipients: [service.payTo] });
    balance = toUnits("20");
    const { id } = (await http(buyer, "/agreements", input())).body;
    await c.db.update(agreements).set({ chainId: 1, status: "funded" }).where(eq(agreements.id, id));
    evidenceId = (await http(seller, `/agreements/${id}/evidence`, { milestoneIndex: 0, title: "Certificate", content: "document" })).body.id;
    agentId = (await http(buyer, "/agents", { name: "A", purpose: "P", asset: "XLM", maxPerPayment: "5", budget: "20", expiresAt: later, serviceIds: [service.id] })).body.id;
    await c.db.update(agents).set({ vaultId: VAULT, status: "active" }).where(eq(agents.id, agentId));
  });

  it("pays, stores a receipt and attaches the report", async () => {
    const r = await go();
    expect(r.request.status).toBe("paid");
    expect(r.receipt).toMatchObject({ amount: price.amount, asset: "XLM", ledger: 7 });
    const [e] = await c.db.select().from(evidence).where(eq(evidence.receiptId, r.receipt!.id));
    expect(e?.source).toBe("agent");
  });

  const cases: [string, Partial<typeof price>, () => void, string][] = [
    ["over the payment limit", { amount: toUnits("6").toString() }, () => {}, "payment_limit"],
    ["over the budget", {}, () => (vault.spent = toUnits("19.5")), "remaining_budget"],
    ["an unapproved recipient", { payTo: stranger.publicKey() }, () => {}, "recipient"],
    ["an unapproved asset", { asset: ASSETS.USDC.contract }, () => {}, "asset"],
    ["the wrong network", { network: "stellar:pubnet" as never }, () => {}, "network"],
    ["an expired permission", {}, () => (vault.expiresAt = 1), "not_expired"],
    ["a frozen agent", {}, () => (vault.frozen = true), "permission_active"],
    ["insufficient funds", {}, () => (balance = 1n), "sufficient_funds"],
  ];
  it.each(cases)("refuses %s", async (_n, offer, arrange, id) => {
    arrange();
    const r = await go(buyer402(offer));
    expect(r.request.status).toBe("rejected");
    expect(failed(r)).toEqual([id]);
    expect(r.receipt).toBeNull();
  });

  it("refuses to pay for the same document twice, even at the same moment", async () => {
    const both = await Promise.all([go(), go()]);
    expect(both.map((r) => r.request.status).sort()).toEqual(["paid", "rejected"]);
    expect(failed(both.find((r) => r.request.status === "rejected")!)).toEqual(["not_duplicate"]);
  });

  it("can retry after a refusal, but not after a payment with an unknown result", async () => {
    vault.frozen = true;
    expect((await go()).request.status).toBe("rejected");
    vault.frozen = false;
    const lost = await go(buyer402({}, () => ({ status: "failed", error: "timeout", paymentSent: true })));
    expect(lost.request.status).toBe("unconfirmed");
    expect(failed(await go())).toEqual(["not_duplicate"]);
  });

  it("does not let anyone but the owner use the agent", async () => {
    const buy = buyer402();
    await expect(go(buy, stranger)).rejects.toThrow("Agent not found");
    await expect(go(buy, seller)).rejects.toThrow("Agent not found");
    expect(buy).not.toHaveBeenCalled();
  });

  it("records the refused checks in the audit trail", async () => {
    vault.frozen = true;
    await go();
    const log = (await http(buyer, "/activity")).body;
    expect(log[0]).toMatchObject({ action: "payment.policy_checked", outcome: "rejected", actorType: "agent" });
    expect(log[0].detail.failed).toEqual(["permission_active"]);
    expect(await c.db.select().from(paymentRequests).where(eq(paymentRequests.agentId, agentId))).toHaveLength(1);
  });
});

describe("assistant", () => {
  it("has no tool that approves, releases, signs or changes a budget", () => {
    const names = assistantTools(c, buyer.publicKey(), { reply: "", actions: [] }).map((t) => t.name);
    expect(names).toEqual([
      "create_agreement_draft", "validate_agreement", "get_agreement_status", "get_agent_permissions", "request_agent_payment",
      "get_payment_receipt", "analyze_evidence", "submit_evidence", "request_milestone_approval",
    ]);
  });
  it("runs tools with the signed-in person's access", async () => {
    const { id } = (await http(buyer, "/agreements", input())).body;
    const status = assistantTools(c, stranger.publicKey(), { reply: "", actions: [] }).find((t) => t.name === "get_agreement_status")!;
    await expect(status.run({ agreement_id: id } as never, {} as never)).rejects.toThrow("Agreement not found");
  });

  const ask = (who: Keypair, content: string) => http(who, "/ai/chat", { messages: [{ role: "user", content }] });
  /** Stands in for Google. Each reply is used once, in order. */
  function google(...replies: (number | object[])[]) {
    c.config.ai = { provider: "gemini", model: "gemini-test" };
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    const f = vi.fn(async (_url: string, _init: RequestInit) => {
      const r = replies.shift() ?? 500;
      if (typeof r === "number") return new Response("{}", { status: r });
      const status = r.some((x: any) => x.type === "function_call") ? "requires_action" : "completed";
      return Response.json({ id: "i", status, steps: r });
    });
    vi.stubGlobal("fetch", f);
    return { calls: f.mock.calls, sent: (n: number) => JSON.parse(f.mock.calls[n]![1].body as string) };
  }
  const says = (text: string) => [{ type: "model_output", content: [{ type: "text", text }] }];
  const uses = (name: string, args: object) => [{ type: "thought", signature: "sig" }, { type: "function_call", id: "call1", name, arguments: args }];
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    c.config.ai = { provider: "rules", model: "" };
  });
  const funded = async () => {
    const { id } = (await http(buyer, "/agreements", input())).body;
    await c.db.update(agreements).set({ status: "funded" }).where(eq(agreements.id, id));
    return id as string;
  };

  it("answers from the user's own records when there is no AI", async () => {
    const id = await funded();
    await http(seller, `/agreements/${id}/evidence`, { milestoneIndex: 0, title: "Certificate", content: "Production is done" });
    const r = (await ask(seller, "What is waiting on me?")).body;
    expect(r).toMatchObject({ by: "rules", actions: [] });
    expect(r.reply).toContain("Solar, Production: submit your evidence");
    expect((await ask(stranger, "Show my agreements")).body.reply).toContain("no agreements yet");
    expect((await ask(buyer, "Approve the milestone")).body.reply).toContain("I can't do that");
    const d = (await ask(buyer, "Draft an agreement worth 700 XLM: 700 after delivery")).body;
    expect(d.draft).toMatchObject({ total: "700", asset: "XLM", milestones: [{ amount: "700" }] });
  });
  it("runs Gemini's tool calls and returns its steps unchanged", async () => {
    const id = await funded();
    const g = google(uses("get_agreement_status", { agreement_id: id }), says("It is funded."));
    expect((await ask(buyer, "Status?")).body).toMatchObject({ reply: "It is funded.", by: "gemini" });
    expect(g.sent(0)).toMatchObject({ model: "gemini-test", store: false });
    expect(g.sent(0).tools).toHaveLength(9);
    expect(g.calls[0]![1].body).not.toContain("test-key");
    const [, thought, call, result] = g.sent(1).input;
    expect([thought, call]).toEqual(uses("get_agreement_status", { agreement_id: id }));
    expect(result).toMatchObject({ type: "function_result", call_id: "call1" });
    expect(result.result[0].text).toContain('"status":"funded"');
  });
  it("gives Gemini no more access than the signed-in person, and no unlisted tool", async () => {
    const id = await funded();
    let g = google(uses("get_agreement_status", { agreement_id: id }), says("Not found."));
    await ask(stranger, "Status?");
    expect(g.sent(1).input.at(-1)).toMatchObject({ is_error: true, result: [{ text: "Agreement not found" }] });
    g = google(uses("approve_milestone", { agreement_id: id }), says("I cannot."));
    await ask(buyer, "Pay it");
    expect(g.sent(1).input.at(-1)).toMatchObject({ is_error: true, result: [{ text: "There is no such tool" }] });
  });
  it.each([["over its limit", [429]], ["down twice", [503, 503]], ["given a bad key", [400]], ["empty", [says("")]]])("uses built-in answers when Gemini is %s", async (_n, replies) => {
    google(...(replies as (number | object[])[]));
    expect((await ask(buyer, "hello")).body).toMatchObject({ by: "rules", reply: expect.stringContaining("I can answer these") });
  });
  it("does not repeat what Gemini did before it failed", async () => {
    const id = await funded();
    google(uses("submit_evidence", { agreement_id: id, milestone: 0, title: "Note", content: "Done" }), 429);
    const r = (await ask(seller, "Add this evidence")).body;
    expect(r).toMatchObject({ by: "rules", actions: ["Added evidence"], reply: expect.stringContaining("stopped before it finished") });
    expect(await c.db.select().from(evidence).where(eq(evidence.agreementId, id))).toHaveLength(1);
  });
  it("drafts with Gemini, and falls back if the draft is malformed", async () => {
    const draft = { title: "Panels", description: "", asset: "XLM", total: "5", milestones: [{ title: "a", condition: "b", amount: "4", days: 1 }], missing: [], explanation: "" };
    google(says(JSON.stringify(draft)), says('{"title":1}'));
    const prompt = { prompt: "700 XLM after delivery" };
    expect((await http(buyer, "/ai/draft", prompt)).body).toEqual({ draft: { ...draft, missing: ["Milestones that add up to 5 (they add up to 4)"] }, by: "gemini" });
    expect((await http(buyer, "/ai/draft", prompt)).body).toMatchObject({ by: "rules", draft: { total: "700" } });
  });
  it("labels built-in evidence checks, and never calls a failed report ready", async () => {
    const id = await funded();
    await http(seller, `/agreements/${id}/evidence`, { milestoneIndex: 0, title: "Certificate", content: "Production finished" });
    const check = async () => (await http(buyer, `/agreements/${id}/analyze`, { milestoneIndex: 0 })).body;
    expect(await check()).toMatchObject({ model: "Built-in checks", result: { recommendation: "ask_for_more" } });
    const report = JSON.stringify({ report: { findings: [{ check: "Sums", result: "fail", detail: "Totals differ" }] } });
    const [own] = await c.db.select().from(evidence).where(eq(evidence.agreementId, id));
    await c.db.insert(evidence).values({ ...own!, id: `${own!.id}-r`, source: "agent", content: report });
    expect((await check()).result).toMatchObject({ recommendation: "do_not_approve_yet", inconsistencies: ["Agent report, Sums: Totals differ"] });
    // A seller cannot pass off their own text as an agent's report.
    await c.db.update(evidence).set({ source: "seller" }).where(eq(evidence.id, `${own!.id}-r`));
    expect((await check()).result.inconsistencies).toEqual([]);
  });
});
