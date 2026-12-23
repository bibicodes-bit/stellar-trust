import { Keypair } from "@stellar/stellar-sdk";
import { agentInputSchema, agreementInputSchema, canonicalJson, evidenceBundleHash, fromUnits, toUnits } from "@stellar-trust/shared";
import { describe, expect, it } from "vitest";
import { draftWithRules } from "../apps/api/src/draft.ts";

const later = new Date(Date.now() + 86_400_000).toISOString();
const agreement = {
  title: "Solar equipment",
  seller: Keypair.random().publicKey(),
  arbiter: Keypair.random().publicKey(),
  asset: "XLM",
  total: "2000",
  milestones: [500, 700, 800].map((n) => ({ title: "m", condition: "c", amount: String(n), deadline: later })),
};
const problems = (v: unknown) => agreementInputSchema.safeParse(v).error?.issues.map((i) => i.message) ?? [];

describe("amounts", () => {
  it("converts without losing precision", () => {
    expect(toUnits("12.5")).toBe(125_000_000n);
    expect(toUnits("0.0000001")).toBe(1n);
    expect(fromUnits(125_000_000n)).toBe("12.5");
    expect(fromUnits(-1n)).toBe("-0.0000001");
    expect(fromUnits(toUnits("999999999999999.9999999"))).toBe("999999999999999.9999999");
  });
  it.each(["", "-1", "1e3", "1.12345678", "abc", "1,000"])("rejects %j", (s) => expect(() => toUnits(s)).toThrow());
});

describe("agreement validation", () => {
  it("accepts milestones that add up", () => expect(problems(agreement)).toEqual([]));
  it("rejects milestones that do not add up", () =>
    expect(problems({ ...agreement, total: "2100" })[0]).toContain("add up to 2000"));
  it("rejects a seller who is also the arbiter", () =>
    expect(problems({ ...agreement, arbiter: agreement.seller })).toHaveLength(1));
  it("rejects past deadlines and bad addresses", () => {
    const past = agreement.milestones.map((m) => ({ ...m, deadline: "2020-01-01T00:00:00Z" }));
    expect(problems({ ...agreement, milestones: past })).toHaveLength(3);
    expect(problems({ ...agreement, seller: "GABC" })).toHaveLength(1);
  });
});

it("rejects an agent whose payment limit exceeds its budget", () => {
  const a = { name: "a", purpose: "p", asset: "XLM", maxPerPayment: "30", budget: "20", expiresAt: later, serviceIds: ["x"] };
  expect(agentInputSchema.safeParse(a).success).toBe(false);
  expect(agentInputSchema.safeParse({ ...a, maxPerPayment: "20" }).success).toBe(true);
});

it("hashes equal data equally, whatever its order", () => {
  expect(canonicalJson({ b: 1, a: [{ d: 1, c: undefined }] })).toBe('{"a":[{"d":1}],"b":1}');
  expect(evidenceBundleHash(["b", "a"])).toBe(evidenceBundleHash(["a", "b"]));
  expect(evidenceBundleHash(["a"])).not.toBe(evidenceBundleHash(["a", "b"]));
});

it("drafts the brief's example without a language model", () => {
  const d = draftWithRules(
    "I need a supplier agreement worth $2,000. Release $500 when the order is confirmed, $700 after production, and $800 after delivery.",
  );
  expect(d.total).toBe("2000");
  expect(d.milestones.map((m) => m.amount)).toEqual(["500", "700", "800"]);
  expect(d.missing).toHaveLength(2);
});
