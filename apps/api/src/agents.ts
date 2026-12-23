import { randomUUID } from "node:crypto";
import { agentKeypair, purchase, type PurchaseResult, vaultSigner } from "@stellar-trust/agent";
import {
  type AgentInput,
  type AgentStatus,
  ASSETS,
  type AssetCode,
  assetByContract,
  evaluatePolicy,
  NETWORK,
  sha256Hex,
  toUnits,
} from "@stellar-trust/shared";
import type { xdr } from "@stellar/stellar-sdk";
import { and, desc, eq } from "drizzle-orm";
import { getAgreement } from "./agreements.ts";
import { v } from "./chain.ts";
import type { Ctx } from "./context.ts";
import { HttpError } from "./errors.ts";
import { agents, evidence, paymentRequests, receipts, transactions } from "./schema.ts";

type Agent = typeof agents.$inferSelect;
export type AgentAction = "deploy" | "freeze" | "unfreeze" | "set_policy" | "withdraw";

function resolveServices(c: Ctx, ids: string[]) {
  return ids.map((id) => {
    const s = c.config.services.find((x) => x.id === id);
    if (!s) throw new HttpError(400, "Choose a service from the approved list");
    return s;
  });
}

export async function createAgent(c: Ctx, owner: string, i: AgentInput) {
  const id = randomUUID();
  const recipients = [...new Set(resolveServices(c, i.serviceIds).map((s) => s.payTo))];
  await c.db.insert(agents).values({
    id,
    owner,
    name: i.name,
    purpose: i.purpose,
    publicKey: agentKeypair(c.config.agentSeed, id).publicKey(),
    asset: i.asset,
    network: NETWORK,
    maxPerPayment: toUnits(i.maxPerPayment).toString(),
    budget: toUnits(i.budget).toString(),
    expiresAt: new Date(i.expiresAt),
    serviceIds: i.serviceIds,
    recipients,
  });
  await c.audit({ actor: owner, action: "agent.drafted", detail: { name: i.name, budget: i.budget, asset: i.asset }, agentId: id });
  return id;
}

export async function getAgent(c: Ctx, owner: string, id: string): Promise<Agent> {
  const [a] = await c.db.select().from(agents).where(and(eq(agents.id, id), eq(agents.owner, owner)));
  if (!a) throw new HttpError(404, "Agent not found");
  return a;
}

export const listAgents = (c: Ctx, owner: string) =>
  c.db.select().from(agents).where(eq(agents.owner, owner)).orderBy(desc(agents.createdAt));

export async function agentDetail(c: Ctx, owner: string, id: string) {
  const a = await getAgent(c, owner, id);
  const [requests, txs, balance] = await Promise.all([
    c.db
      .select({ request: paymentRequests, receipt: receipts })
      .from(paymentRequests)
      .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
      .where(eq(paymentRequests.agentId, id))
      .orderBy(desc(paymentRequests.createdAt)),
    c.db.select().from(transactions).where(eq(transactions.agentId, id)).orderBy(desc(transactions.createdAt)),
    a.vaultId ? c.chain.balance(a.asset as AssetCode, a.vaultId) : 0n,
  ]);
  return { ...a, vaultBalance: balance.toString(), requests, transactions: txs };
}

/** Changes to an agent are contract calls that only its owner can sign. */
export async function agentOperation(
  c: Ctx,
  owner: string,
  id: string,
  action: AgentAction,
  o: { amount?: string; maxPerPayment?: string; budget?: string; expiresAt?: string },
): Promise<{ op: xdr.Operation; amount?: string; asset: string }> {
  const a = await getAgent(c, owner, id);
  const seconds = (d: Date) => Math.floor(d.getTime() / 1000);
  if (action === "deploy") {
    if (a.vaultId) throw new HttpError(409, "This agent already has a vault");
    const key = agentKeypair(c.config.agentSeed, a.id);
    return {
      asset: a.asset,
      amount: a.budget,
      op: c.chain.deployVault(owner, c.config.vaultWasmHash, [
        v.address(owner),
        v.bytes(key.rawPublicKey()),
        v.address(ASSETS[a.asset as AssetCode].contract),
        v.i128(BigInt(a.maxPerPayment)),
        v.i128(BigInt(a.budget)),
        v.u64(seconds(a.expiresAt)),
        v.addresses(a.recipients),
        v.i128(BigInt(a.budget)),
      ]),
    };
  }
  if (!a.vaultId) throw new HttpError(409, "Authorize this agent first");
  const units = (s: string | undefined, fallback: string) => {
    try {
      return s === undefined ? BigInt(fallback) : toUnits(s);
    } catch {
      throw new HttpError(400, "Enter an amount with up to 7 decimals");
    }
  };
  switch (action) {
    case "freeze":
    case "unfreeze":
      return { asset: a.asset, op: c.chain.call(a.vaultId, "set_frozen", v.bool(action === "freeze")) };
    case "withdraw": {
      const amount = o.amount === undefined ? await c.chain.balance(a.asset as AssetCode, a.vaultId) : units(o.amount, "0");
      if (amount <= 0n) throw new HttpError(409, "The vault is empty");
      return { asset: a.asset, amount: amount.toString(), op: c.chain.call(a.vaultId, "withdraw", v.i128(amount)) };
    }
    case "set_policy": {
      const expiresAt = o.expiresAt ? new Date(o.expiresAt) : a.expiresAt;
      if (!(expiresAt.getTime() > Date.now())) throw new HttpError(400, "The expiry must be in the future");
      const max = units(o.maxPerPayment, a.maxPerPayment);
      const budget = units(o.budget, a.budget);
      if (max <= 0n || max > budget) throw new HttpError(400, "The per-payment limit must be above zero and within the budget");
      return {
        asset: a.asset,
        op: c.chain.call(a.vaultId, "set_policy", v.i128(max), v.i128(budget), v.u64(seconds(expiresAt)), v.addresses(a.recipients)),
      };
    }
  }
}

/** Copies the vault contract's policy and spend into the database. */
export async function syncAgent(c: Ctx, id: string) {
  const [a] = await c.db.select().from(agents).where(eq(agents.id, id));
  if (!a?.vaultId) return;
  const s = await c.chain.vault(a.vaultId);
  await c.db
    .update(agents)
    .set({
      spent: s.spent.toString(),
      budget: s.budget.toString(),
      maxPerPayment: s.maxPerPayment.toString(),
      expiresAt: new Date(s.expiresAt * 1000),
      recipients: s.recipients,
      status: s.frozen ? "frozen" : "active",
    })
    .where(eq(agents.id, id));
}

/** One payment at a time per agent, so two requests cannot share a budget. */
const queues = new Map<string, Promise<unknown>>();
function serialize<T>(key: string, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(job, job);
  const tail = run.catch(() => {});
  queues.set(key, tail);
  void tail.then(() => queues.get(key) === tail && queues.delete(key));
  return run;
}

export interface PurchaseInput {
  serviceId: string;
  evidenceId: string;
}

/**
 * Buys a service for a piece of evidence and attaches the result.
 *
 * `requestedBy` is the signed-in person. The assistant calls this same
 * function, so it gets no shortcut around any check.
 */
export function runPurchase(
  c: Ctx,
  requestedBy: string,
  agentId: string,
  i: PurchaseInput,
  actorType: "person" | "assistant" = "person",
  buy: typeof purchase = purchase,
) {
  return serialize(agentId, () => execute(c, requestedBy, agentId, i, actorType, buy));
}

async function execute(
  c: Ctx,
  requestedBy: string,
  agentId: string,
  i: PurchaseInput,
  actorType: "person" | "assistant",
  buy: typeof purchase,
) {
  const agent = await getAgent(c, requestedBy, agentId);
  if (!agent.vaultId) throw new HttpError(409, "Authorize this agent first");
  const vaultId = agent.vaultId;
  if (!agent.serviceIds.includes(i.serviceId)) throw new HttpError(403, "This agent is not approved to use that service");
  const [service] = resolveServices(c, [i.serviceId]);
  const [doc] = await c.db.select().from(evidence).where(eq(evidence.id, i.evidenceId));
  if (!doc) throw new HttpError(404, "Evidence not found");
  await getAgreement(c, requestedBy, doc.agreementId);

  const dedupeKey = sha256Hex([agentId, i.serviceId, doc.contentHash].join("|"));
  const id = randomUUID();
  const base = { id, agentId, agreementId: doc.agreementId, milestoneIndex: doc.milestoneIndex, serviceId: i.serviceId, dedupeKey };
  // The unique active_key makes the database refuse a second live payment.
  const claimed = await c.db
    .insert(paymentRequests)
    .values({ ...base, activeKey: dedupeKey, status: "checking" })
    .onConflictDoNothing({ target: paymentRequests.activeKey })
    .returning();
  const duplicate = claimed.length === 0;
  if (duplicate) await c.db.insert(paymentRequests).values({ ...base, status: "checking" });

  const update = (set: Partial<typeof paymentRequests.$inferInsert>) =>
    c.db.update(paymentRequests).set(set).where(eq(paymentRequests.id, id));
  const audit = (action: string, outcome: "ok" | "rejected" | "failed", detail: Record<string, unknown>, txHash?: string) =>
    c.audit({ actor: agentId, actorType: "agent", action, outcome, detail: { requestedBy, via: actorType, ...detail }, agreementId: doc.agreementId, agentId, txHash });

  let paid = false;
  let result: PurchaseResult;
  try {
    result = await buy({
      url: service!.url,
      body: { document: doc.content },
      asset: ASSETS[agent.asset as AssetCode].contract,
      signer: vaultSigner(vaultId, agentKeypair(c.config.agentSeed, agentId)),
      rpcUrl: c.config.rpcUrl,
      authorize: async (r) => {
        // Limits and spend come from the contract, not from our own records.
        const [vault, balance] = await Promise.all([
          c.chain.vault(vaultId),
          c.chain.balance(agent.asset as AssetCode, vaultId),
        ]);
        const decision = evaluatePolicy({
          requestedBy,
          owner: agent.owner,
          status: (vault.frozen ? "frozen" : agent.status) as AgentStatus,
          now: Math.floor(Date.now() / 1000),
          expiresAt: vault.expiresAt,
          approvedAsset: ASSETS[agent.asset as AssetCode].contract,
          approvedNetwork: agent.network,
          approvedRecipients: vault.recipients,
          maxPerPayment: vault.maxPerPayment,
          budget: vault.budget,
          spent: vault.spent,
          balance,
          duplicate,
          payment: { recipient: r.payTo, asset: r.asset, network: r.network, amount: BigInt(r.amount) },
        });
        paid = decision.allowed;
        await update({
          status: decision.allowed ? "paying" : "rejected",
          checks: decision.checks,
          requirement: r,
          asset: assetByContract(r.asset) ?? r.asset,
          recipient: r.payTo,
          amount: r.amount,
          ...(decision.allowed ? {} : { activeKey: null }),
        });
        await audit("payment.policy_checked", decision.allowed ? "ok" : "rejected", {
          service: i.serviceId,
          amount: r.amount,
          asset: assetByContract(r.asset) ?? r.asset,
          failed: decision.checks.filter((x) => !x.passed).map((x) => x.id),
        });
        return decision.allowed;
      },
    });
  } catch (e) {
    // Unknown errors after approval keep the lock, because money may have moved.
    const error = e instanceof Error ? e.message : String(e);
    await update({ status: paid ? "unconfirmed" : "failed", error, ...(paid ? {} : { activeKey: null }) });
    await audit("payment.failed", "failed", { error });
    throw new HttpError(502, `The service could not be reached: ${error}`);
  }

  if (result.status === "rejected") return loadRequest(c, id);
  if (result.status === "failed") {
    await update({
      status: result.paymentSent ? "unconfirmed" : "failed",
      error: result.error,
      ...(result.paymentSent ? {} : { activeKey: null }),
    });
    await audit("payment.failed", "failed", { error: result.error, paymentSent: result.paymentSent });
    await syncAgent(c, agentId).catch(() => {});
    return loadRequest(c, id);
  }

  // The service says it was paid. Confirm that with the network ourselves.
  const { settlement, requirement } = result;
  const tx = await c.chain.wait(settlement.transaction);
  const response = result.body as { report?: { documentSha256?: string } } | null;
  const problem =
    tx.status !== "confirmed"
      ? "The payment transaction is not confirmed on Stellar yet"
      : response?.report?.documentSha256 !== doc.contentHash
        ? "The service returned a report for a different document"
        : null;
  const receiptId = randomUUID();
  if (tx.status === "confirmed") {
    await c.db.insert(receipts).values({
      id: receiptId,
      paymentRequestId: id,
      agentId,
      serviceUrl: service!.url,
      payer: settlement.payer ?? vaultId,
      recipient: requirement.payTo,
      asset: assetByContract(requirement.asset) ?? requirement.asset,
      amount: requirement.amount,
      txHash: settlement.transaction,
      ledger: tx.ledger,
      facilitator: c.config.facilitatorUrl,
      settlement,
      response: result.body ?? {},
    });
  }
  if (!problem) {
    const content = JSON.stringify(result.body, null, 2);
    await c.db.insert(evidence).values({
      id: randomUUID(),
      agreementId: doc.agreementId,
      milestoneIndex: doc.milestoneIndex,
      title: `${service!.name} of “${doc.title}”`,
      content,
      contentHash: sha256Hex(content),
      source: "agent",
      addedBy: agentId,
      receiptId,
    });
  }
  await update({ status: tx.status === "confirmed" ? "paid" : "unconfirmed", error: problem });
  await audit("payment.settled", problem ? "failed" : "ok", { amount: requirement.amount, asset: agent.asset, error: problem ?? undefined }, settlement.transaction);
  await syncAgent(c, agentId).catch(() => {});
  return loadRequest(c, id);
}

async function loadRequest(c: Ctx, id: string) {
  const [row] = await c.db
    .select({ request: paymentRequests, receipt: receipts })
    .from(paymentRequests)
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .where(eq(paymentRequests.id, id));
  return row!;
}
