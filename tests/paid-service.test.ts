import { Keypair } from "@stellar/stellar-sdk";
import type { FacilitatorClient } from "@x402/core/server";
import { ASSETS, NETWORK, sha256Hex } from "@stellar-trust/shared";
import { purchase } from "@stellar-trust/agent";
import { createEd25519Signer } from "@x402/stellar";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createService } from "../apps/paid-service/src/app.ts";
import { validContainer, validGtin, validIban, validLei, verifyDocument } from "../apps/paid-service/src/verify.ts";

describe("document checks", () => {
  it("applies the published check digits", () => {
    expect(validContainer("CSQU3054383")).toBe(true); // ISO 6346's own example
    expect(validContainer("CSQU3054384")).toBe(false);
    expect(validIban("GB82WEST12345698765432")).toBe(true);
    expect(validIban("GB82WEST12345698765433")).toBe(false);
    expect(validLei("529900T8BM49AURSDO55")).toBe(true);
    expect(validLei("529900T8BM49AURSDO56")).toBe(false);
    expect(validGtin("4006381333931")).toBe(true);
    expect(validGtin("4006381333932")).toBe(false);
  });
  const doc = "Supplier: Helios\nCertificate no: PC-1\nDate: 2026-12-01\nContainer: CSQU3054383\n10 x 70.00 = 700.00";
  it("grades consistent, inconsistent and incomplete documents", () => {
    const now = new Date("2026-12-23");
    expect(verifyDocument(doc, now).verdict).toBe("consistent");
    expect(verifyDocument(doc.replace("700.00", "900.00"), now).verdict).toBe("inconsistent");
    expect(verifyDocument(doc.replace("2026-12-01", "2027-12-01"), now).verdict).toBe("inconsistent");
    expect(verifyDocument("Hello", now).verdict).toBe("incomplete");
  });
});

const payTo = Keypair.random().publicKey();
const verify = vi.fn<FacilitatorClient["verify"]>();
const settle = vi.fn<FacilitatorClient["settle"]>();
const facilitator: FacilitatorClient = {
  verify,
  settle,
  getSupported: async () => ({
    kinds: [{ x402Version: 2, scheme: "exact", network: NETWORK, extra: { areFeesSponsored: true } }],
    extensions: [],
    signers: {},
  }),
};
const app = createService({ payTo, prices: { USDC: "0.10", XLM: "1" }, facilitator, reportKey: Keypair.random() });
const url = "http://service.test/api/verify-document";
const post = (headers: Record<string, string> = {}, body: unknown = { document: "Hello" }) =>
  app.request(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const decode = (h: string | null) => JSON.parse(Buffer.from(h!, "base64").toString());

/** A payment header with a chosen offer. Only the facilitator is faked. */
async function paymentHeader(change: Record<string, unknown> = {}) {
  const required = decode((await post()).headers.get("PAYMENT-REQUIRED"));
  const payload = {
    x402Version: 2,
    resource: required.resource,
    accepted: { ...required.accepts[0], ...change },
    payload: { transaction: "AAAA" },
  };
  return { "PAYMENT-SIGNATURE": Buffer.from(JSON.stringify(payload)).toString("base64") };
}

describe("x402 paid service", () => {
  beforeEach(() => {
    verify.mockReset().mockResolvedValue({ isValid: true, payer: "C" });
    settle.mockReset().mockResolvedValue({ success: true, transaction: "abc", network: NETWORK, payer: "C" });
  });

  it("answers an unpaid request with the payment requirement", async () => {
    const r = await post();
    expect(r.status).toBe(402);
    const { accepts } = decode(r.headers.get("PAYMENT-REQUIRED"));
    expect(accepts[0]).toMatchObject({ scheme: "exact", network: NETWORK, asset: ASSETS.USDC.contract, amount: "1000000", payTo });
    expect(accepts[1]).toMatchObject({ asset: ASSETS.XLM.contract, amount: "10000000" });
    expect(verify).not.toHaveBeenCalled();
  });

  it("returns a signed report and receipt after payment", async () => {
    const r = await post(await paymentHeader());
    expect(r.status).toBe(200);
    expect(((await r.json()) as any).report.documentSha256).toBe(sha256Hex("Hello"));
    expect(decode(r.headers.get("PAYMENT-RESPONSE"))).toMatchObject({ success: true, transaction: "abc" });
    expect(settle).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["wrong asset", { asset: Keypair.random().publicKey() }],
    ["wrong network", { network: "stellar:pubnet" }],
    ["lower amount", { amount: "1" }],
    ["other recipient", { payTo: Keypair.random().publicKey() }],
  ])("rejects a payment for the %s without calling the facilitator", async (_n, change) => {
    const r = await post(await paymentHeader(change));
    expect(r.status).toBe(402);
    expect(verify).not.toHaveBeenCalled();
    expect(settle).not.toHaveBeenCalled();
  });

  it("rejects a payment the facilitator finds invalid or expired", async () => {
    verify.mockResolvedValue({ isValid: false, invalidReason: "invalid_exact_stellar_signature_expiration_too_far" });
    const r = await post(await paymentHeader());
    expect(r.status).toBe(402);
    expect(await r.text()).not.toContain("documentSha256");
    expect(settle).not.toHaveBeenCalled();
  });

  it("withholds the result when settlement fails", async () => {
    settle.mockResolvedValue({ success: false, errorReason: "failed", transaction: "", network: NETWORK });
    const r = await post(await paymentHeader());
    expect(r.status).toBe(402);
    expect(await r.text()).not.toContain("documentSha256");
  });

  it("does not charge for a malformed request", async () => {
    expect((await post(await paymentHeader(), {})).status).toBe(400);
    expect(settle).not.toHaveBeenCalled();
  });
});

describe("agent client", () => {
  const signer = { address: "C", signAuthEntry: vi.fn(), authorizeEntry: vi.fn() };
  const buy = (authorize: () => Promise<boolean>, f: typeof fetch = async (u, i) => app.request(String(u), i as RequestInit)) =>
    purchase({ url, body: { document: "Hello" }, asset: ASSETS.XLM.contract, signer: signer as never, authorize, fetch: f });

  it("signs and sends nothing when policy refuses", async () => {
    const authorize = vi.fn(async () => false);
    const r = await buy(authorize);
    expect(r.status).toBe("rejected");
    expect(authorize).toHaveBeenCalledWith(expect.objectContaining({ asset: ASSETS.XLM.contract, payTo }));
    expect(signer.authorizeEntry).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
  });

  it("gets past the x402 library's default-asset guard for the approved asset", async () => {
    const real = createEd25519Signer(Keypair.random().secret(), NETWORK);
    const r = await purchase({ url, body: { document: "Hello" }, asset: ASSETS.XLM.contract, signer: real, authorize: async () => true, rpcUrl: "http://127.0.0.1:1", fetch: async (u, i) => app.request(String(u), i as RequestInit) });
    // It must get as far as the network, which is unreachable here.
    expect(r).toMatchObject({ status: "failed", paymentSent: false });
    expect((r as { error: string }).error).not.toContain("spendControls");
  });

  it("does not pay a service that never asked for payment", async () => {
    const r = await buy(async () => true, async () => new Response("{}"));
    expect(r).toMatchObject({ status: "failed", paymentSent: false });
  });
});
