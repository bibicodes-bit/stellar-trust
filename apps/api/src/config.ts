import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import deployment from "../../../deployments/testnet.json" with { type: "json" };

const root = fileURLToPath(new URL("../../../", import.meta.url));

export interface ServiceEntry {
  id: string;
  name: string;
  description: string;
  url: string;
  payTo: string;
}

export interface Config {
  port: number;
  host: string;
  rpcUrl: string;
  facilitatorUrl: string;
  escrowId: string;
  vaultWasmHash: string;
  agentSeed: string;
  databaseUrl?: string;
  dataDir: string;
  webDist: string;
  /** Which AI answers. "rules" means none, only the built-in answers. */
  ai: { provider: "gemini" | "claude" | "rules"; model: string };
  /** Agents can only buy from services listed here. */
  services: ServiceEntry[];
}

/** Uses AGENT_MASTER_SEED, or creates a local Testnet seed on first run. */
function agentSeed(dataDir: string): string {
  if (process.env.AGENT_MASTER_SEED) return process.env.AGENT_MASTER_SEED;
  if (process.env.NODE_ENV === "production") throw new Error("AGENT_MASTER_SEED is required in production");
  const file = join(dataDir, "agent-seed");
  if (!existsSync(file)) {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  return readFileSync(file, "utf8").trim();
}

export function aiFromEnv(env = process.env): Config["ai"] {
  if (env.GEMINI_API_KEY) return { provider: "gemini", model: env.GEMINI_MODEL || "gemini-3.5-flash-lite" };
  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE)
    return { provider: "claude", model: env.ANTHROPIC_MODEL || "claude-opus-5-6" };
  return { provider: "rules", model: "Built-in answers" };
}

export function loadConfig(): Config {
  const dataDir = process.env.DATA_DIR || join(root, ".data");
  return {
    port: Number(process.env.PORT || 4020),
    host: process.env.HOST || "127.0.0.1",
    rpcUrl: process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org",
    facilitatorUrl: process.env.FACILITATOR_URL || "https://www.x402.org/facilitator",
    escrowId: process.env.ESCROW_CONTRACT_ID || deployment.escrowContractId,
    vaultWasmHash: process.env.VAULT_WASM_HASH || deployment.vaultWasmHash,
    agentSeed: agentSeed(dataDir),
    databaseUrl: process.env.DATABASE_URL || undefined,
    dataDir,
    webDist: join(root, "apps/web/dist"),
    ai: aiFromEnv(),
    services: [
      {
        id: "document-verification",
        name: "Document Verification",
        description: "Checks a trade document's arithmetic, dates and standard check digits.",
        url: process.env.VERIFICATION_SERVICE_URL || "http://localhost:4021/api/verify-document",
        payTo: process.env.SERVICE_PAY_TO || deployment.servicePayTo,
      },
    ],
  };
}
