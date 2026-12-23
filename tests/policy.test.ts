import { evaluatePolicy, type PolicyCheckId, type PolicyInput } from "@stellar-trust/shared";
import { describe, expect, it } from "vitest";

const ok: PolicyInput = {
  requestedBy: "owner",
  owner: "owner",
  status: "active",
  now: 1_000,
  expiresAt: 2_000,
  approvedAsset: "USDC",
  approvedNetwork: "stellar:testnet",
  approvedRecipients: ["service"],
  maxPerPayment: 5n,
  budget: 20n,
  spent: 10n,
  balance: 10n,
  duplicate: false,
  payment: { recipient: "service", asset: "USDC", network: "stellar:testnet", amount: 5n },
};

describe("spending policy", () => {
  it("allows a payment that passes every check", () => {
    const d = evaluatePolicy(ok);
    expect(d.allowed).toBe(true);
    expect(d.checks).toHaveLength(11);
  });

  const cases: [string, Partial<PolicyInput>, PolicyCheckId][] = [
    ["someone else asks", { requestedBy: "stranger" }, "human_authorization"],
    ["the agent is frozen", { status: "frozen" }, "permission_active"],
    ["the agent was never authorized", { status: "draft" }, "permission_active"],
    ["the permission expires this second", { now: 2_000 }, "not_expired"],
    ["the network is wrong", { payment: { ...ok.payment, network: "stellar:pubnet" } }, "network"],
    ["the asset is wrong", { payment: { ...ok.payment, asset: "XLM" } }, "asset"],
    ["the recipient is not approved", { payment: { ...ok.payment, recipient: "thief" } }, "recipient"],
    ["the amount is zero", { payment: { ...ok.payment, amount: 0n } }, "amount_valid"],
    ["the amount is negative", { payment: { ...ok.payment, amount: -1n } }, "amount_valid"],
    ["one payment is too large", { payment: { ...ok.payment, amount: 6n } }, "payment_limit"],
    ["the budget would be exceeded", { spent: 16n }, "remaining_budget"],
    ["the vault cannot cover it", { balance: 4n }, "sufficient_funds"],
    ["it was already paid for", { duplicate: true }, "not_duplicate"],
  ];
  it.each(cases)("refuses when %s", (_name, change, failed) => {
    const d = evaluatePolicy({ ...ok, ...change });
    expect(d.allowed).toBe(false);
    expect(d.checks.filter((c) => !c.passed).map((c) => c.id)).toEqual([failed]);
  });

  it("allows spending exactly up to the budget", () => {
    expect(evaluatePolicy({ ...ok, spent: 15n }).allowed).toBe(true);
  });
});
