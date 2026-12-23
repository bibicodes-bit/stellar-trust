/**
 * Prepare, sign, submit. The server prepares a transaction and remembers its
 * hash; the person signs it in their wallet; the server submits it only if the
 * hash is unchanged. The server never holds a person's key.
 */
import { randomUUID } from "node:crypto";
import { Keypair, type xdr } from "@stellar/stellar-sdk";
import { and, eq, inArray } from "drizzle-orm";
import { type AgentAction, agentOperation, syncAgent } from "./agents.ts";
import { type AgreementAction, agreementOperation, syncAgreement } from "./agreements.ts";
import { ChainError, type TxResult } from "./chain.ts";
import type { Ctx } from "./context.ts";
import { HttpError } from "./errors.ts";
import { agents, agreements, transactions } from "./schema.ts";

type Tx = typeof transactions.$inferSelect;

async function prepare(
  c: Ctx,
  signer: string,
  kind: string,
  built: { op: xdr.Operation; amount?: string; asset: string },
  link: { agreementId?: string; milestoneIndex?: number; agentId?: string },
) {
  const { xdr: envelope, hash } = await c.chain.prepare(signer, built.op).catch((e) => {
    throw e instanceof ChainError ? new HttpError(409, e.message) : e;
  });
  const id = randomUUID();
  await c.db.insert(transactions).values({ id, hash, kind, signer, asset: built.asset, amount: built.amount, ...link });
  return { id, hash, xdr: envelope };
}

export async function prepareAgreementTx(
  c: Ctx,
  who: string,
  agreementId: string,
  action: AgreementAction,
  o: { milestone?: number; evidenceHash?: string; toSeller?: string },
) {
  const built = await agreementOperation(c, who, agreementId, action, o);
  return prepare(c, who, `escrow.${action}`, built, { agreementId, milestoneIndex: o.milestone });
}

export async function prepareAgentTx(
  c: Ctx,
  who: string,
  agentId: string,
  action: AgentAction,
  o: { amount?: string; maxPerPayment?: string; budget?: string; expiresAt?: string },
) {
  return prepare(c, who, `agent.${action}`, await agentOperation(c, who, agentId, action, o), { agentId });
}

export async function submitTx(c: Ctx, who: string, id: string, signedXdr: string): Promise<Tx> {
  const [row] = await c.db.select().from(transactions).where(and(eq(transactions.id, id), eq(transactions.signer, who)));
  if (!row) throw new HttpError(404, "Transaction not found");
  let tx;
  try {
    tx = c.chain.parse(signedXdr);
  } catch {
    throw new HttpError(400, "The wallet returned an unreadable transaction");
  }
  const hash = tx.hash();
  if (Buffer.from(hash).toString("hex") !== row.hash) {
    throw new HttpError(400, "The signed transaction is not the one that was prepared");
  }
  const key = Keypair.fromPublicKey(who);
  if (!tx.signatures.some((s) => key.verify(hash, s.signature.toBytes()))) {
    throw new HttpError(400, "The transaction is not signed by your account");
  }
  const [claimed] = await c.db
    .update(transactions)
    .set({ status: "submitted" })
    .where(and(eq(transactions.id, id), eq(transactions.status, "prepared")))
    .returning();
  if (!claimed) throw new HttpError(409, "This transaction was already submitted");
  return finish(c, row, await c.chain.submit(tx));
}

async function finish(c: Ctx, row: Tx, r: TxResult): Promise<Tx> {
  if (r.status !== "pending") {
    // Record the new contract before the transaction counts as confirmed.
    if (r.status === "confirmed") await apply(c, row, r);
    await c.db
      .update(transactions)
      .set({ status: r.status, ledger: r.ledger, error: r.error, confirmedAt: r.status === "confirmed" ? new Date() : null })
      .where(eq(transactions.id, row.id));
    await c.audit({
      actor: row.signer,
      action: row.kind,
      outcome: r.status === "confirmed" ? "ok" : "failed",
      detail: { milestone: row.milestoneIndex ?? undefined, amount: row.amount ?? undefined, asset: row.asset ?? undefined, error: r.error },
      agreementId: row.agreementId,
      agentId: row.agentId,
      txHash: row.hash,
    });
  }
  const [now] = await c.db.select().from(transactions).where(eq(transactions.id, row.id));
  return now!;
}

async function apply(c: Ctx, row: Tx, r: TxResult) {
  if (row.agreementId) {
    if (row.kind === "escrow.create") {
      await c.db.update(agreements).set({ chainId: Number(r.returnValue) }).where(eq(agreements.id, row.agreementId));
    }
    await syncAgreement(c, row.agreementId);
  }
  if (row.agentId) {
    if (row.kind === "agent.deploy") {
      await c.db.update(agents).set({ vaultId: String(r.returnValue) }).where(eq(agents.id, row.agentId));
    }
    await syncAgent(c, row.agentId);
  }
}

/** Settles transactions that were still pending when their request ended. */
export async function reconcile(c: Ctx) {
  const open = await c.db.select().from(transactions).where(inArray(transactions.status, ["submitted"]));
  for (const row of open) {
    const r = await c.chain.lookup(row.hash);
    if (r.status !== "pending") await finish(c, row, r);
    // A prepared transaction is valid for five minutes and can never land later.
    else if (Date.now() - row.createdAt.getTime() > 10 * 60_000) {
      await finish(c, row, { status: "failed", error: "The network never included this transaction" });
    }
  }
}
