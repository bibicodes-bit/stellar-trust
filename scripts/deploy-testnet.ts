/**
 * Deploys the contracts to Testnet and records what happened.
 * Run `stellar contract build` first. Keys stay in .data, which git ignores.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Address, Asset, BASE_FEE, Keypair, Networks, Operation, rpc, scValToNative, TransactionBuilder, type xdr } from "@stellar/stellar-sdk";
import { ASSETS } from "../packages/shared/src/index.ts";

const server = new rpc.Server(process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org");

async function account(name: string): Promise<Keypair> {
  mkdirSync(".data", { recursive: true });
  const file = `.data/${name}.secret`;
  if (existsSync(file)) return Keypair.fromSecret(readFileSync(file, "utf8").trim());
  const key = Keypair.random();
  const r = await fetch(`https://friendbot.stellar.org?addr=${key.publicKey()}`);
  if (!r.ok) throw new Error(`Friendbot answered ${r.status}`);
  writeFileSync(file, key.secret(), { mode: 0o600 });
  return key;
}

async function send(key: Keypair, op: xdr.Operation) {
  const tx = new TransactionBuilder(await server.getAccount(key.publicKey()), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(op)
    .setTimeout(120)
    .build();
  const soroban = op.body.type === "invokeHostFunction";
  const ready = soroban ? await server.prepareTransaction(tx) : tx;
  ready.sign(key);
  const sent = await server.sendTransaction(ready);
  if (sent.status === "ERROR") throw new Error(`Refused: ${sent.errorResult?.result.type}`);
  const done = await server.pollTransaction(sent.hash, { attempts: 40 });
  if (done.status !== "SUCCESS") throw new Error(`${sent.hash}: ${done.status}`);
  return { hash: sent.hash, value: done.returnValue ? scValToNative(done.returnValue) : undefined };
}

const [deployer, service] = await Promise.all([account("deployer"), account("service")]);
const wasm = (n: string) => readFileSync(`target/wasm32v1-none/release/stellar_trust_${n}.wasm`);

const usdc = new Asset("USDC", ASSETS.USDC.issuer!);
if (usdc.contractId(Networks.TESTNET) !== ASSETS.USDC.contract) throw new Error("The USDC contract does not match its issuer");
if (Asset.native().contractId(Networks.TESTNET) !== ASSETS.XLM.contract) throw new Error("The XLM contract ID is wrong");
// The demo service needs a trustline before anyone can pay it in USDC.
const [trustline, escrowUpload] = await Promise.all([
  send(service, Operation.changeTrust({ asset: usdc })),
  send(deployer, Operation.uploadContractWasm({ wasm: wasm("escrow") })),
]);
const vaultUpload = await send(deployer, Operation.uploadContractWasm({ wasm: wasm("agent_vault") }));
const hex = (b: unknown) => Buffer.from(b as Uint8Array).toString("hex");
const escrow = await send(
  deployer,
  Operation.createCustomContract({ address: new Address(deployer.publicKey()), wasmHash: escrowUpload.value as Buffer }),
);

const out = {
  network: "stellar:testnet",
  deployedAt: new Date().toISOString(),
  escrowContractId: String(escrow.value),
  escrowWasmHash: hex(escrowUpload.value),
  vaultWasmHash: hex(vaultUpload.value),
  servicePayTo: service.publicKey(),
  deployer: deployer.publicKey(),
  transactions: { escrowUpload: escrowUpload.hash, vaultUpload: vaultUpload.hash, escrowDeploy: escrow.hash, serviceTrustline: trustline.hash },
};
writeFileSync("deployments/testnet.json", `${JSON.stringify(out, null, 2)}\n`);
console.log(out);
