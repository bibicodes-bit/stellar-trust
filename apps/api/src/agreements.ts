import { randomUUID } from "node:crypto";
import {
  type AgreementInput,
  ASSETS,
  type AssetCode,
  canonicalJson,
  evidenceBundleHash,
  sha256Hex,
  toUnits,
} from "@stellar-trust/shared";
import { and, asc, desc, eq, or } from "drizzle-orm";
import type { xdr } from "@stellar/stellar-sdk";
import { v } from "./chain.ts";
import type { Ctx } from "./context.ts";
import { HttpError } from "./errors.ts";
import { agreements, analyses, evidence, milestones, paymentRequests, receipts, transactions } from "./schema.ts";

type Agreement = typeof agreements.$inferSelect;
export type AgreementAction =
  | "create" | "fund" | "cancel" | "submit" | "approve" | "refund" | "dispute" | "resolve" | "resolve_timeout";

export async function createAgreement(c: Ctx, buyer: string, input: AgreementInput) {
  if (buyer === input.seller || buyer === input.arbiter) {
    throw new HttpError(400, "The buyer, seller and arbiter must be three different accounts");
  }
  const id = randomUUID();
  // The contract stores this hash, so neither side can later claim other terms.
  const termsHash = sha256Hex(canonicalJson({ ...input, buyer }));
  await c.db.transaction(async (tx) => {
    await tx.insert(agreements).values({
      id,
      contractId: c.config.escrowId,
      title: input.title,
      description: input.description,
      buyer,
      seller: input.seller,
      arbiter: input.arbiter,
      asset: input.asset,
      total: toUnits(input.total).toString(),
      termsHash,
    });
    await tx.insert(milestones).values(
      input.milestones.map((m, index) => ({
        agreementId: id,
        index,
        title: m.title,
        condition: m.condition,
        amount: toUnits(m.amount).toString(),
        deadline: new Date(m.deadline),
      })),
    );
  });
  await c.audit({ actor: buyer, action: "agreement.drafted", detail: { title: input.title, termsHash }, agreementId: id });
  return id;
}

const isParty = (a: Agreement, who: string) => [a.buyer, a.seller, a.arbiter].includes(who);

/** Loads an agreement, or answers 404 to anyone who is not a party to it. */
export async function getAgreement(c: Ctx, who: string, id: string): Promise<Agreement> {
  const [a] = await c.db.select().from(agreements).where(eq(agreements.id, id));
  // A draft is private to its buyer until it is on-chain.
  if (!a || !isParty(a, who) || (a.status === "draft" && a.buyer !== who)) {
    throw new HttpError(404, "Agreement not found");
  }
  return a;
}

export async function listAgreements(c: Ctx, who: string) {
  const rows = await c.db
    .select()
    .from(agreements)
    .where(or(eq(agreements.buyer, who), eq(agreements.seller, who), eq(agreements.arbiter, who)))
    .orderBy(desc(agreements.createdAt));
  const visible = rows.filter((a) => a.status !== "draft" || a.buyer === who);
  return Promise.all(visible.map(async (a) => ({ ...a, milestones: await getMilestones(c, a.id) })));
}

export const getMilestones = (c: Ctx, agreementId: string) =>
  c.db.select().from(milestones).where(eq(milestones.agreementId, agreementId)).orderBy(asc(milestones.index));

export async function agreementDetail(c: Ctx, who: string, id: string) {
  const a = await getAgreement(c, who, id);
  const [ms, ev, txs, an, buys] = await Promise.all([
    getMilestones(c, id),
    c.db.select().from(evidence).where(eq(evidence.agreementId, id)).orderBy(asc(evidence.createdAt)),
    c.db.select().from(transactions).where(eq(transactions.agreementId, id)).orderBy(desc(transactions.createdAt)),
    c.db.select().from(analyses).where(eq(analyses.agreementId, id)).orderBy(desc(analyses.createdAt)),
    c.db
      .select({ request: paymentRequests, receipt: receipts })
      .from(paymentRequests)
      .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
      .where(eq(paymentRequests.agreementId, id))
      .orderBy(desc(paymentRequests.createdAt)),
  ]);
  return {
    ...a,
    milestones: ms.map((m) => ({
      ...m,
      // What the seller would commit now, so the page can show a mismatch.
      currentEvidenceHash: currentHash(ev, m.index),
    })),
    evidence: ev,
    transactions: txs,
    analyses: an,
    purchases: buys,
  };
}

function currentHash(ev: (typeof evidence.$inferSelect)[], index: number): string | null {
  const own = ev.filter((e) => e.milestoneIndex === index && e.source === "seller");
  return own.length ? evidenceBundleHash(own.map((e) => e.contentHash)) : null;
}

export async function addEvidence(
  c: Ctx,
  who: string,
  i: { agreementId: string; milestoneIndex: number; title: string; content: string },
  actorType: "person" | "assistant" = "person",
) {
  const a = await getAgreement(c, who, i.agreementId);
  if (who !== a.seller) throw new HttpError(403, "Only the seller can add evidence for their milestones");
  if (a.status !== "funded") throw new HttpError(409, "Evidence can be added once the agreement is funded");
  const m = (await getMilestones(c, a.id))[i.milestoneIndex];
  if (!m) throw new HttpError(404, "Milestone not found");
  if (!["pending", "submitted"].includes(m.status)) throw new HttpError(409, "This milestone is already settled or in dispute");
  const row = {
    id: randomUUID(),
    ...i,
    contentHash: sha256Hex(i.content),
    source: "seller",
    addedBy: who,
  };
  await c.db.insert(evidence).values(row);
  await c.audit({ actor: who, actorType, action: "evidence.added", detail: { title: i.title, sha256: row.contentHash }, agreementId: a.id });
  return row.id;
}

export async function requestApproval(c: Ctx, who: string, id: string, index: number, actorType: "person" | "assistant" = "person") {
  const a = await getAgreement(c, who, id);
  const m = (await getMilestones(c, id))[index];
  if (!m) throw new HttpError(404, "Milestone not found");
  if (m.status !== "submitted") throw new HttpError(409, "The seller has not submitted evidence for this milestone yet");
  await c.db.update(milestones).set({ approvalRequestedAt: new Date() }).where(eq(milestones.id, m.id));
  await c.audit({ actor: who, actorType, action: "approval.requested", detail: { milestone: index }, agreementId: a.id });
}

/** Builds the contract call for an action, after checking who is asking. */
export async function agreementOperation(
  c: Ctx,
  who: string,
  id: string,
  action: AgreementAction,
  o: { milestone?: number; evidenceHash?: string; toSeller?: string },
): Promise<{ op: xdr.Operation; amount?: string; asset: string }> {
  const a = await getAgreement(c, who, id);
  const need = (role: "buyer" | "seller" | "arbiter") => {
    if (a[role] !== who) throw new HttpError(403, `Only the ${role} can do this`);
  };
  const call = (fn: string, ...args: xdr.ScVal[]) => c.chain.call(a.contractId, fn, ...args);
  const ms = await getMilestones(c, id);

  if (action === "create") {
    need("buyer");
    if (a.status !== "draft") throw new HttpError(409, "This agreement is already on-chain");
    return {
      asset: a.asset,
      op: call(
        "create",
        v.address(a.buyer),
        v.address(a.seller),
        v.address(a.arbiter),
        v.address(ASSETS[a.asset as AssetCode].contract),
        v.hash(a.termsHash),
        v.milestones(ms.map((m) => ({ amount: BigInt(m.amount), deadline: Math.floor(m.deadline.getTime() / 1000) }))),
      ),
    };
  }

  if (a.chainId === null) throw new HttpError(409, "Create this agreement on-chain first");
  const cid = v.u64(a.chainId);
  if (action === "fund") {
    need("buyer");
    return { op: call("fund", cid), amount: a.total, asset: a.asset };
  }
  if (action === "cancel") {
    need("buyer");
    return { op: call("cancel", cid), asset: a.asset };
  }

  const m = ms[o.milestone ?? -1];
  if (!m) throw new HttpError(404, "Milestone not found");
  const index = v.u32(m.index);
  switch (action) {
    case "submit": {
      need("seller");
      const hash = currentHash(await c.db.select().from(evidence).where(eq(evidence.agreementId, id)), m.index);
      if (!hash) throw new HttpError(409, "Add at least one piece of evidence first");
      return { op: call("submit", cid, index, v.hash(hash)), asset: a.asset };
    }
    case "approve": {
      need("buyer");
      // Three things must agree: what the buyer saw, what is stored here and
      // what the contract holds. The contract checks the last one again.
      const stored = currentHash(await c.db.select().from(evidence).where(eq(evidence.agreementId, id)), m.index);
      if (!o.evidenceHash || o.evidenceHash !== m.evidenceHash || stored !== m.evidenceHash) {
        throw new HttpError(409, "The evidence does not match what the seller submitted on-chain. Review it again before approving");
      }
      return { op: call("approve", cid, index, v.hash(o.evidenceHash)), amount: m.amount, asset: a.asset };
    }
    case "resolve": {
      need("arbiter");
      let to: bigint;
      try {
        to = toUnits(o.toSeller ?? "");
      } catch {
        throw new HttpError(400, "Enter how much the seller receives");
      }
      if (to > BigInt(m.amount)) throw new HttpError(400, "The seller cannot receive more than the milestone amount");
      return { op: call("resolve", cid, index, v.i128(to)), amount: m.amount, asset: a.asset };
    }
    case "refund":
    case "dispute":
    case "resolve_timeout": {
      if (who !== a.buyer && who !== a.seller) throw new HttpError(403, "Only the buyer or seller can do this");
      return { op: call(action, cid, index, v.address(who)), amount: action === "dispute" ? undefined : m.amount, asset: a.asset };
    }
  }
}

/** The contract is the source of truth. This copies its state into the database. */
export async function syncAgreement(c: Ctx, id: string) {
  const [a] = await c.db.select().from(agreements).where(eq(agreements.id, id));
  if (!a || a.chainId === null) return;
  const s = await c.chain.agreement(a.contractId, a.chainId);
  await c.db.update(agreements).set({ status: s.status }).where(eq(agreements.id, id));
  await Promise.all(
    s.milestones.map((m, index) =>
      c.db
        .update(milestones)
        .set({
          status: m.status,
          evidenceHash: m.evidence ?? null,
          ...(m.status === "submitted" ? {} : { approvalRequestedAt: null }),
        })
        .where(and(eq(milestones.agreementId, id), eq(milestones.index, index))),
    ),
  );
}
