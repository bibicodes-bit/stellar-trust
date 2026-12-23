import type { Chain } from "./chain.ts";
import type { Config } from "./config.ts";
import type { Db } from "./db.ts";
import { auditEvents } from "./schema.ts";

export interface AuditInput {
  actor: string;
  actorType?: "person" | "agent" | "assistant" | "system";
  action: string;
  outcome?: "ok" | "rejected" | "failed";
  detail?: Record<string, unknown>;
  agreementId?: string | null;
  agentId?: string | null;
  txHash?: string | null;
}

export interface Ctx {
  db: Db;
  chain: Chain;
  config: Config;
  audit(e: AuditInput): Promise<void>;
}

export const createContext = (db: Db, chain: Chain, config: Config): Ctx => ({
  db,
  chain,
  config,
  async audit(e) {
    await db.insert(auditEvents).values({ actorType: "person", outcome: "ok", ...e });
  },
});
