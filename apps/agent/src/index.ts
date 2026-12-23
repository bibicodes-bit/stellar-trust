/**
 * The agent's x402 buyer client. It never decides whether a payment is
 * allowed: the caller passes `authorize`, which must approve the exact payment
 * requirement before anything is signed.
 */
import { createHmac } from "node:crypto";
import { authorizeEntry, Keypair, nativeToScVal } from "@stellar/stellar-sdk";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import type { PaymentRequired, PaymentRequirements, SettleResponse } from "@x402/core/types";
import type { ClientStellarSigner } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { NETWORK } from "@stellar-trust/shared";

/** Each agent's key is derived from one server secret, so none is ever stored. */
export function agentKeypair(masterSeed: string, agentId: string): Keypair {
  const seed = createHmac("sha256", masterSeed).update(`stellar-trust/agent/${agentId}`).digest();
  return Keypair.fromRawEd25519Seed(seed);
}

/** Pays from the vault contract (C...) and signs with the agent's key. */
export function vaultSigner(vault: string, agent: Keypair): ClientStellarSigner {
  return {
    address: vault,
    signAuthEntry: async () => {
      throw new Error("Vault payments are signed through authorizeEntry");
    },
    authorizeEntry: (entry, _signer, validUntil, passphrase, forAddress) =>
      authorizeEntry(
        entry,
        async (_preimage, payload) => ({
          // The vault's __check_auth takes the raw 64-byte signature.
          signatureScVal: nativeToScVal(agent.sign(payload), { type: "bytes" }),
        }),
        validUntil,
        passphrase,
        forAddress,
      ),
  };
}

export type PurchaseResult =
  | { status: "rejected"; paymentRequired: PaymentRequired }
  | { status: "failed"; paymentRequired?: PaymentRequired; error: string; paymentSent: boolean }
  | {
      status: "paid";
      paymentRequired: PaymentRequired;
      requirement: PaymentRequirements;
      settlement: SettleResponse;
      body: unknown;
    };

export interface PurchaseOptions {
  url: string;
  body: unknown;
  asset: string;
  signer: ClientStellarSigner;
  rpcUrl?: string;
  authorize: (requirement: PaymentRequirements) => Promise<boolean>;
  fetch?: typeof fetch;
}

/** Request, receive a 402, get authorization, pay, retry, return the result. */
export async function purchase(o: PurchaseOptions): Promise<PurchaseResult> {
  const doFetch = o.fetch ?? fetch;
  const request = (headers: Record<string, string> = {}) =>
    doFetch(o.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(o.body),
      // A redirect could move a signed payment to another host.
      redirect: "error",
      signal: AbortSignal.timeout(90_000),
    });

  const client = new x402Client().register(
    NETWORK,
    new ExactStellarScheme(o.signer, o.rpcUrl ? { url: o.rpcUrl } : undefined),
  );
  const http = new x402HTTPClient(client);

  const first = await request();
  if (first.status !== 402) {
    return { status: "failed", error: `Expected 402 Payment Required, got ${first.status}`, paymentSent: false };
  }
  const paymentRequired = http.getPaymentRequiredResponse((n) => first.headers.get(n), await first.json().catch(() => undefined));

  // Prefer the vault's asset. If the service does not offer it, the policy
  // still sees the first offer and records why it was refused.
  const requirement =
    paymentRequired.accepts.find((a) => a.network === NETWORK && a.asset === o.asset) ?? paymentRequired.accepts[0];
  if (!requirement) return { status: "failed", paymentRequired, error: "The service offered no way to pay", paymentSent: false };
  if (!(await o.authorize(requirement))) return { status: "rejected", paymentRequired };

  // The library has its own spend guard. Allow exactly what was authorized.
  client.setSpendControls({
    allowedAssets: [{ network: NETWORK, asset: requirement.asset, maxAmountPerPayment: requirement.amount }],
  });

  let headers: Record<string, string>;
  try {
    // Only the approved requirement is passed on, so nothing else can be signed.
    const payload = await client.createPaymentPayload({ ...paymentRequired, accepts: [requirement] });
    headers = http.encodePaymentSignatureHeader(payload);
  } catch (e) {
    return { status: "failed", paymentRequired, error: message(e), paymentSent: false };
  }

  try {
    const paid = await request(headers);
    const body: unknown = await paid.json().catch(() => null);
    if (!paid.ok) {
      const again = paid.headers.get("PAYMENT-REQUIRED");
      const reason = again ? http.getPaymentRequiredResponse((n) => paid.headers.get(n)).error : undefined;
      return { status: "failed", paymentRequired, error: reason ?? `The service answered ${paid.status}`, paymentSent: true };
    }
    const settlement = http.getPaymentSettleResponse((n) => paid.headers.get(n));
    if (!settlement.success) {
      return { status: "failed", paymentRequired, error: settlement.errorReason ?? "Settlement failed", paymentSent: true };
    }
    return { status: "paid", paymentRequired, requirement, settlement, body };
  } catch (e) {
    // The payment may have settled. The caller must not retry blindly.
    return { status: "failed", paymentRequired, error: message(e), paymentSent: true };
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
