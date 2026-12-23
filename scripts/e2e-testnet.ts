/**
 * The full journey on Testnet, through the same HTTP API the web app uses.
 * Needs `npm start` running. Writes every transaction hash to
 * deployments/e2e-testnet.json.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { contract, hash, Keypair, nativeToScVal, Networks, rpc, TransactionBuilder } from "@stellar/stellar-sdk";
import { agentKeypair, purchase, vaultSigner } from "../apps/agent/src/index.ts";
import { ASSETS, fromUnits, toUnits, txUrl } from "../packages/shared/src/index.ts";

const BASE = process.env.API_URL || "http://localhost:4020/api";
const log: { step: string; hash?: string; result?: string }[] = [];
const note = (step: string, tx?: string, result?: string) => {
  log.push({ step, hash: tx, result });
  console.log(`${step}${result ? `: ${result}` : ""}${tx ? `\n    ${txUrl(tx)}` : ""}`);
};
function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(`Failed: ${what}`);
}

class Person {
  key = Keypair.random();
  token = "";
  address = this.key.publicKey();
  async call<T = any>(path: string, body?: unknown): Promise<T> {
    const r = await fetch(BASE + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data: any = await r.json();
    if (!r.ok) throw new Error(`${path}: ${data.error}`);
    return data;
  }
  async join() {
    const f = await fetch(`https://friendbot.stellar.org?addr=${this.address}`);
    check(f.ok, "Friendbot funds the account");
    const c = await this.call("/auth/challenge", { address: this.address });
    const payload = hash(new TextEncoder().encode(`Stellar Signed Message:\n${c.message}`));
    const signature = Buffer.from(this.key.sign(payload)).toString("base64");
    this.token = (await this.call("/auth/session", { id: c.id, signature })).token;
  }
  async tx(path: string, body: unknown): Promise<string> {
    const p = await this.call(path, body);
    const t = TransactionBuilder.fromXdr(p.xdr, Networks.TESTNET);
    t.sign(this.key);
    const r = await this.call(`/tx/${p.id}/submit`, { signedXdr: t.toXdr() });
    check(r.status === "confirmed", `${JSON.stringify(body)} confirms (${r.status} ${r.error ?? ""})`);
    return r.hash;
  }
  balance = async () => toUnits(fromUnits((await this.call("/balances")).XLM));
}
const refused = (p: Promise<unknown>) => p.then(() => "", (e: Error) => e.message);

const [buyer, seller, arbiter] = [new Person(), new Person(), new Person()];
await Promise.all([buyer.join(), seller.join(), arbiter.join()]);
note("Buyer, supplier and arbiter signed in");

const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const { id } = await buyer.call("/agreements", {
  title: "Solar equipment supply",
  description: "Panels and inverters from an international supplier.",
  seller: seller.address,
  arbiter: arbiter.address,
  asset: "XLM",
  total: "2000",
  milestones: [
    { title: "Order confirmation", condition: "Buyer approves the confirmation", amount: "500", deadline: days(7) },
    { title: "Production completed", condition: "Production evidence reviewed", amount: "700", deadline: days(30) },
    { title: "Delivery completed", condition: "Buyer approves delivery evidence", amount: "800", deadline: days(60) },
  ],
});
// The agreement and the agent are both the buyer's, so these run in order.
note("Agreement created", await buyer.tx(`/agreements/${id}/tx`, { action: "create" }));
note("Escrow funded with 2,000 XLM", await buyer.tx(`/agreements/${id}/tx`, { action: "fund" }));

const cfg = await buyer.call("/config");
const agent = await buyer.call("/agents", {
  name: "Procurement Assistant", purpose: "Checks supplier documents", asset: "XLM",
  maxPerPayment: "5", budget: "20", expiresAt: days(30), serviceIds: ["document-verification"],
});
note("Agent vault deployed with a 20 XLM budget", await buyer.tx(`/agents/${agent.id}/tx`, { action: "deploy" }));

const doc = `PRODUCTION COMPLETION CERTIFICATE\nCertificate no: HS-2026-0417\nSupplier: Helios Solar Manufacturing\nDate: 2026-12-20\n10 x 70.00 = 700.00\nContainer: CSQU3054383`;
const ev = await seller.call(`/agreements/${id}/evidence`, { milestoneIndex: 1, title: "Production certificate", content: doc });
note("Supplier submitted evidence for milestone 2", await seller.tx(`/agreements/${id}/tx`, { action: "submit", milestone: 1 }));

const buy = () => buyer.call(`/agents/${agent.id}/purchase`, { serviceId: "document-verification", evidenceId: ev.id });
const paid = await buy();
check(paid.request.status === "paid", `the x402 purchase is paid (${paid.request.status} ${paid.request.error ?? ""})`);
note("Agent paid the verification service through x402", paid.receipt.txHash, `${fromUnits(paid.receipt.amount)} XLM, verdict ${paid.receipt.response.report.verdict}`);

const again = await buy();
check(again.request.status === "rejected", "a duplicate purchase is refused");
note("Duplicate purchase refused by policy", undefined, again.request.checks.filter((c: any) => !c.passed).map((c: any) => c.id).join(", "));

// Skip every server check and sign with the agent's real key. Only the vault
// contract stands in the way.
const vault = (await buyer.call(`/agents/${agent.id}`)).vaultId;
const seed = process.env.AGENT_MASTER_SEED || readFileSync(".data/agent-seed", "utf8").trim();
await buyer.tx(`/agents/${agent.id}/tx`, { action: "set_policy", maxPerPayment: "0.5", budget: "20" });
const rogue = vaultSigner(vault, agentKeypair(seed, agent.id));
const blocked = await purchase({
  url: cfg.services[0].url, body: { document: "rogue" }, asset: ASSETS.XLM.contract, signer: rogue, authorize: async () => true,
});
const why = blocked.status === "failed" ? blocked.error : blocked.status;
check(blocked.status === "failed" && !blocked.paymentSent && why.includes("Error(Auth, InvalidAction)"), `the network refuses the vault's authorization (${why})`);
// The x402 client drops the reason, so read it from the same signed transfer.
const rpcUrl = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
const transfer = await contract.AssembledTransaction.build({
  contractId: ASSETS.XLM.contract, method: "transfer", networkPassphrase: Networks.TESTNET, rpcUrl, parseResultXdr: (r) => r,
  args: [nativeToScVal(vault, { type: "address" }), nativeToScVal(cfg.services[0].payTo, { type: "address" }), nativeToScVal(toUnits("1"), { type: "i128" })],
});
const { sequence } = await new rpc.Server(rpcUrl).getLatestLedger();
await transfer.signAuthEntries({ address: vault, expiration: sequence + 12, authorizeEntry: rogue.authorizeEntry });
await transfer.simulate();
const events = JSON.stringify(transfer.simulation?.events ?? [], (_k, v) => (typeof v === "bigint" ? v.toString() : v));
if (process.env.DEBUG_EVENTS) writeFileSync(".data/events.json", events);
check(/"contract(Code)?":\s*8\b/.test(events), "the vault's own error is #8, OverPaymentLimit");
note("With all server checks skipped, the vault contract refused an over-limit payment", undefined, "vault error #8, OverPaymentLimit");

const detail = await buyer.call(`/agreements/${id}`);
const m = detail.milestones[1];
check((await refused(seller.call(`/agreements/${id}/tx`, { action: "approve", milestone: 1, evidenceHash: m.evidenceHash }))).includes("Only the buyer"), "the seller cannot approve");
const before = await seller.balance();
note("Buyer approved milestone 2 and escrow released 700 XLM", await buyer.tx(`/agreements/${id}/tx`, { action: "approve", milestone: 1, evidenceHash: m.evidenceHash }));
check((await seller.balance()) - before === toUnits("700"), "the supplier receives exactly 700 XLM");
check(await refused(buyer.call(`/agreements/${id}/tx`, { action: "approve", milestone: 1, evidenceHash: m.evidenceHash })), "a second release is refused");
note("Second release of the same milestone refused");

note("Buyer disputed milestone 3", await buyer.tx(`/agreements/${id}/tx`, { action: "dispute", milestone: 2 }));
note("Arbiter split milestone 3: 300 to the supplier, 500 to the buyer", await arbiter.tx(`/agreements/${id}/tx`, { action: "resolve", milestone: 2, toSeller: "300" }));
note("Supplier refunded milestone 1", await seller.tx(`/agreements/${id}/tx`, { action: "refund", milestone: 0 }));
check((await buyer.call(`/agreements/${id}`)).status === "closed", "the agreement closes");
note("Agreement closed with every milestone settled");

writeFileSync(
  "deployments/e2e-testnet.json",
  `${JSON.stringify({ ranAt: new Date().toISOString(), escrowContractId: cfg.escrowId, agreementNumber: detail.chainId, agentVault: vault, buyer: buyer.address, supplier: seller.address, arbiter: arbiter.address, serviceUrl: cfg.services[0].url, facilitator: cfg.facilitator, paymentRequirement: paid.request.requirement, settlement: paid.receipt.settlement, serviceResponse: paid.receipt.response, steps: log }, null, 2)}\n`,
);
console.log("\nAll steps passed.");
