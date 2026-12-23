/**
 * Two ways to sign, one interface:
 *  - "extension": Varial (formerly Freighter), where the wallet holds the key.
 *  - "demo": throwaway Testnet keys kept in this browser, so one person can
 *    play buyer, supplier and arbiter. They never leave the browser.
 */
import { hash, Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import * as varial from "@stellar/varial-sdk";

export type DemoRole = "Buyer" | "Supplier" | "Arbiter";
export const DEMO_ROLES: DemoRole[] = ["Buyer", "Supplier", "Arbiter"];
export interface Account {
  address: string;
  kind: "demo" | "extension";
  role?: DemoRole;
}

const KEYS = "stellar-trust.demo-keys";

function demoKeys(): Record<DemoRole, string> | null {
  try {
    return JSON.parse(localStorage.getItem(KEYS) ?? "null");
  } catch {
    return null;
  }
}

export function demoAddresses(): Record<DemoRole, string> | null {
  const k = demoKeys();
  return k && (Object.fromEntries(DEMO_ROLES.map((r) => [r, Keypair.fromSecret(k[r]).publicKey()])) as Record<DemoRole, string>);
}

/** Creates and funds the demo accounts once. */
export async function setUpDemo(): Promise<Record<DemoRole, string>> {
  if (!demoKeys()) {
    const keys = Object.fromEntries(DEMO_ROLES.map((r) => [r, Keypair.random().secret()])) as Record<DemoRole, string>;
    await Promise.all(
      DEMO_ROLES.map(async (r) => {
        const address = Keypair.fromSecret(keys[r]).publicKey();
        const res = await fetch(`https://friendbot.stellar.org?addr=${address}`);
        if (!res.ok) throw new Error("Testnet's faucet is busy. Wait a moment and try again");
      }),
    );
    localStorage.setItem(KEYS, JSON.stringify(keys));
  }
  return demoAddresses()!;
}

const fail = (e: { message?: string } | string | undefined) => {
  if (e) throw new Error((typeof e === "string" ? e : e.message) || "The wallet declined the request");
};

export async function connectExtension(): Promise<Account> {
  if (!(await varial.isConnected()).isConnected) {
    throw new Error("No wallet found. Install Varial, or use the demo accounts");
  }
  const r = await varial.requestAccess();
  fail(r.error);
  const n = await varial.getNetwork();
  fail(n.error);
  if (n.networkPassphrase !== Networks.TESTNET) throw new Error("Switch your wallet to Testnet, then connect again");
  return { address: r.address, kind: "extension" };
}

const toBase64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

export async function signMessage(a: Account, message: string): Promise<string> {
  if (a.kind === "demo") {
    const payload = hash(new TextEncoder().encode(`Stellar Signed Message:\n${message}`));
    return toBase64(Keypair.fromSecret(demoKeys()![a.role!]).sign(payload));
  }
  const r = await varial.signMessage(message, { address: a.address, networkPassphrase: Networks.TESTNET });
  fail(r.error);
  if (!r.signedMessage) throw new Error("The wallet did not sign the message");
  return typeof r.signedMessage === "string" ? r.signedMessage : toBase64(new Uint8Array(r.signedMessage));
}

export async function signTransaction(a: Account, xdr: string): Promise<string> {
  if (a.kind === "demo") {
    const tx = TransactionBuilder.fromXdr(xdr, Networks.TESTNET);
    tx.sign(Keypair.fromSecret(demoKeys()![a.role!]));
    return tx.toXdr();
  }
  const r = await varial.signTransaction(xdr, { address: a.address, networkPassphrase: Networks.TESTNET });
  fail(r.error);
  return r.signedTxXdr;
}
