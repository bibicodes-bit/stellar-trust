/** Everything that touches the network. No keys: people sign in their wallet. */
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  nativeToScVal,
  Operation,
  rpc,
  scValToNative,
  type Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { ASSETS, type AssetCode, NETWORK_PASSPHRASE } from "@stellar-trust/shared";

type Val = xdr.ScVal;
export const v = {
  address: (a: string): Val => new Address(a).toScVal(),
  i128: (n: bigint): Val => nativeToScVal(n, { type: "i128" }),
  u64: (n: number | bigint): Val => nativeToScVal(BigInt(n), { type: "u64" }),
  u32: (n: number): Val => nativeToScVal(n, { type: "u32" }),
  bool: (b: boolean): Val => nativeToScVal(b),
  hash: (hex: string): Val => nativeToScVal(new Uint8Array(Buffer.from(hex, "hex")), { type: "bytes" }),
  bytes: (b: Uint8Array): Val => nativeToScVal(new Uint8Array(b), { type: "bytes" }),
  addresses: (a: string[]): Val => nativeToScVal(a.map((x) => new Address(x))),
  milestones: (m: { amount: bigint; deadline: number }[]): Val =>
    xdr.ScVal.scvVec(
      m.map((x) =>
        nativeToScVal(
          { amount: x.amount, deadline: BigInt(x.deadline) },
          { type: { amount: ["symbol", "i128"], deadline: ["symbol", "u64"] } },
        ),
      ),
    ),
};

export interface ChainMilestone {
  status: string;
  evidence?: string;
}
export interface ChainAgreement {
  status: string;
  milestones: ChainMilestone[];
}
export interface ChainVault {
  spent: bigint;
  budget: bigint;
  maxPerPayment: bigint;
  expiresAt: number;
  frozen: boolean;
  recipients: string[];
}
export interface TxResult {
  status: "confirmed" | "failed" | "pending";
  ledger?: number;
  returnValue?: unknown;
  error?: string;
}

/** Contract error codes, in words a person can act on. */
const ESCROW_ERRORS: Record<number, string> = {
  1: "That agreement or milestone does not exist on-chain",
  2: "The buyer, seller and arbiter must be three different accounts",
  3: "An agreement needs between 1 and 10 milestones",
  4: "That amount is not valid",
  5: "Every deadline must be in the future",
  6: "The agreement is not in the right state for this",
  7: "The milestone is not in the right state for this",
  8: "The evidence changed after you reviewed it. Review it again before approving",
  9: "The waiting period has not passed yet",
  10: "The deadline has passed",
  11: "Only the buyer or seller can do this",
};

export function explain(error: string): string {
  const code = /Error\(Contract, #(\d+)\)/.exec(error)?.[1];
  if (/resulting balance is not within|insufficient|underfunded/i.test(error)) return "The account does not hold enough of this asset";
  if (/trustline entry is missing/i.test(error)) return "An account in this transaction cannot hold this asset yet. Add its trustline first";
  if (code && ESCROW_ERRORS[Number(code)]) return ESCROW_ERRORS[Number(code)]!;
  return `The network rejected this transaction: ${error.split("\n")[0]!.slice(0, 200)}`;
}

export class ChainError extends Error {}

const statusName = (s: unknown) => (Array.isArray(s) ? String(s[0]) : String(s)).toLowerCase();

export class Chain {
  readonly rpc: rpc.Server;
  constructor(rpcUrl: string) {
    this.rpc = new rpc.Server(rpcUrl);
  }

  /** Builds and simulates a transaction for `source` to sign. */
  async prepare(source: string, op: xdr.Operation): Promise<{ xdr: string; hash: string }> {
    let account: Account;
    try {
      account = await this.rpc.getAccount(source);
    } catch {
      throw new ChainError("This account does not exist on Testnet yet. Fund it first");
    }
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
      .addOperation(op)
      .setTimeout(300)
      .build();
    const sim = await this.rpc.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new ChainError(explain(sim.error));
    const ready = rpc.assembleTransaction(tx, sim).build();
    return { xdr: ready.toXdr(), hash: Buffer.from(ready.hash()).toString("hex") };
  }

  call(contract: string, fn: string, ...args: Val[]): xdr.Operation {
    return new Contract(contract).call(fn, ...args);
  }

  deployVault(source: string, wasmHash: string, args: Val[]): xdr.Operation {
    return Operation.createCustomContract({
      address: new Address(source),
      wasmHash: Buffer.from(wasmHash, "hex"),
      constructorArgs: args,
    });
  }

  async read(contract: string, fn: string, ...args: Val[]): Promise<unknown> {
    // Reads need no real account: any well-formed source can be simulated.
    const source = new Account(Keypair.fromRawEd25519Seed(Buffer.alloc(32)).publicKey(), "0");
    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
      .addOperation(this.call(contract, fn, ...args))
      .setTimeout(30)
      .build();
    const sim = await this.rpc.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new ChainError(explain(sim.error));
    return scValToNative(sim.result!.retval);
  }

  parse(signedXdr: string): Transaction {
    return TransactionBuilder.fromXdr(signedXdr, NETWORK_PASSPHRASE) as Transaction;
  }

  async submit(tx: Transaction): Promise<TxResult> {
    const sent = await this.rpc.sendTransaction(tx);
    if (sent.status === "ERROR") {
      return { status: "failed", error: sent.errorResult?.result.type ?? "The network refused the transaction" };
    }
    if (sent.status === "TRY_AGAIN_LATER") return { status: "failed", error: "The network is busy. Try again" };
    return this.wait(sent.hash);
  }

  /** Polls until the ledger has a final answer, or gives up as "pending". */
  async wait(hash: string, attempts = 30): Promise<TxResult> {
    for (let i = 0; i < attempts; i++) {
      const r = await this.lookup(hash);
      if (r.status !== "pending") return r;
      await new Promise((ok) => setTimeout(ok, 1000));
    }
    return { status: "pending" };
  }

  async lookup(hash: string): Promise<TxResult> {
    const r = await this.rpc.getTransaction(hash).catch(() => null);
    if (r?.status === "SUCCESS") {
      return {
        status: "confirmed",
        ledger: r.ledger,
        returnValue: r.returnValue ? scValToNative(r.returnValue) : undefined,
      };
    }
    if (r?.status === "FAILED") return { status: "failed", ledger: r.ledger, error: "The transaction failed on-chain" };
    return { status: "pending" };
  }

  async agreement(escrow: string, id: number): Promise<ChainAgreement> {
    const a = (await this.read(escrow, "get", v.u64(id))) as any;
    return {
      status: statusName(a.status),
      milestones: a.milestones.map((m: any) => ({
        status: statusName(m.status),
        evidence: m.evidence ? Buffer.from(m.evidence).toString("hex") : undefined,
      })),
    };
  }

  async vault(id: string): Promise<ChainVault> {
    const s = (await this.read(id, "get")) as any;
    return {
      spent: s.spent,
      budget: s.budget,
      maxPerPayment: s.max_per_payment,
      expiresAt: Number(s.expires_at),
      frozen: s.frozen,
      recipients: s.recipients.map(String),
    };
  }

  async balance(asset: AssetCode, holder: string): Promise<bigint> {
    return (await this.read(ASSETS[asset].contract, "balance", v.address(holder)).catch(() => 0n)) as bigint;
  }
}
