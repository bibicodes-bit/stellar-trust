import type { AgreementDraft, PolicyCheck } from "@stellar-trust/shared";
import type { Account } from "./wallet.ts";

const SESSION = "stellar-trust.session";
export interface Session {
  token: string;
  account: Account;
}
export const loadSession = (): Session | null => JSON.parse(sessionStorage.getItem(SESSION) ?? "null");
export function saveSession(s: Session | null) {
  if (s) sessionStorage.setItem(SESSION, JSON.stringify(s));
  else sessionStorage.removeItem(SESSION);
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const token = loadSession()?.token;
  const r = await fetch(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new Error("Can't reach Stellar Trust. Check that the server is running");
  });
  const data = await r.json().catch(() => ({ error: `The server answered ${r.status}` }));
  if (r.status === 401 && token) {
    saveSession(null);
    window.dispatchEvent(new Event("signed-out"));
  }
  if (!r.ok) throw new Error(data.error);
  return data as T;
}

export interface Milestone {
  index: number;
  title: string;
  condition: string;
  amount: string;
  deadline: string;
  status: "pending" | "submitted" | "released" | "refunded" | "disputed" | "resolved";
  evidenceHash: string | null;
  currentEvidenceHash?: string | null;
  approvalRequestedAt: string | null;
}
export interface Agreement {
  id: string;
  chainId: number | null;
  contractId: string;
  title: string;
  description: string;
  buyer: string;
  seller: string;
  arbiter: string;
  asset: string;
  total: string;
  termsHash: string;
  status: "draft" | "created" | "funded" | "closed" | "cancelled";
  createdAt: string;
  milestones: Milestone[];
}
export interface Evidence {
  id: string;
  agreementId: string;
  milestoneIndex: number;
  title: string;
  content: string;
  contentHash: string;
  source: "seller" | "agent";
  receiptId: string | null;
  createdAt: string;
}
export interface Tx {
  id: string;
  hash: string;
  kind: string;
  signer: string;
  agreementId: string | null;
  milestoneIndex: number | null;
  agentId: string | null;
  asset: string | null;
  amount: string | null;
  status: "prepared" | "submitted" | "confirmed" | "failed";
  error: string | null;
  createdAt: string;
}
export interface Purchase {
  request: {
    id: string;
    agentId: string;
    agreementId: string | null;
    milestoneIndex: number | null;
    serviceId: string;
    status: "checking" | "paying" | "paid" | "rejected" | "failed" | "unconfirmed";
    asset: string | null;
    amount: string | null;
    recipient: string | null;
    checks: PolicyCheck[];
    error: string | null;
    createdAt: string;
  };
  receipt: { txHash: string; ledger: number; facilitator: string; serviceUrl: string; payer: string; response: ServiceResponse } | null;
  agentName?: string;
}
export interface ServiceResponse {
  report: {
    verdict: "consistent" | "inconsistent" | "incomplete";
    summary: string;
    findings: { check: string; result: "pass" | "fail" | "missing"; detail: string }[];
    limitations: string;
  };
  signer: string;
}
export interface Analysis {
  id: string;
  milestoneIndex: number;
  evidenceHash: string;
  model: string;
  createdAt: string;
  result: {
    summary: string;
    details: { label: string; value: string }[];
    supports: string[];
    inconsistencies: string[];
    missing: string[];
    recommendation: "ready_for_review" | "ask_for_more" | "do_not_approve_yet";
  };
}
export interface Profile {
  name: string;
  business: string;
}
export interface AgreementDetail extends Agreement {
  /** By address. Names are not checked; an email is there only once verified. */
  profiles: Record<string, Profile & { email: string | null }>;
  evidence: Evidence[];
  transactions: Tx[];
  analyses: Analysis[];
  purchases: Purchase[];
}
export interface Agent {
  id: string;
  name: string;
  purpose: string;
  publicKey: string;
  vaultId: string | null;
  asset: string;
  network: string;
  maxPerPayment: string;
  budget: string;
  spent: string;
  expiresAt: string;
  serviceIds: string[];
  recipients: string[];
  status: "draft" | "active" | "frozen";
}
export interface AgentDetail extends Agent {
  vaultBalance: string;
  requests: Purchase[];
  transactions: Tx[];
}
export interface AppConfig {
  escrowId: string;
  vaultWasmHash: string;
  facilitator: string;
  services: { id: string; name: string; description: string; url: string; payTo: string }[];
  ai: { provider: AiProvider; model: string };
  email: { configured: boolean };
}
export interface AuditEvent {
  id: number;
  actor: string;
  actorType: "person" | "agent" | "assistant" | "system";
  action: string;
  outcome: "ok" | "rejected" | "failed";
  detail: Record<string, unknown>;
  agreementId: string | null;
  agentId: string | null;
  txHash: string | null;
  createdAt: string;
}
export interface Overview {
  agreements: Agreement[];
  agents: Agent[];
  transactions: Tx[];
  purchases: Purchase[];
}
export type AiProvider = "gemini" | "claude" | "rules";
export const AI_COMPANY = { gemini: "Google Gemini", claude: "Anthropic Claude" } as const;
export type DraftResponse = { draft: AgreementDraft; by: AiProvider };
