/**
 * Deterministic spending policy. This is pure code with no AI input: it runs
 * before the agent key signs anything, and the agent's vault contract enforces
 * the same limits again on-chain.
 */
export type AgentStatus = "draft" | "active" | "frozen";

export interface PolicyInput {
  /** Identity that asked for the payment, and the agent's human owner. */
  requestedBy: string;
  owner: string;
  status: AgentStatus;
  /** Unix seconds. */
  now: number;
  expiresAt: number;
  approvedAsset: string;
  approvedNetwork: string;
  approvedRecipients: string[];
  /** Base units. */
  maxPerPayment: bigint;
  budget: bigint;
  spent: bigint;
  balance: bigint;
  duplicate: boolean;
  payment: { recipient: string; asset: string; network: string; amount: bigint };
}

export type PolicyCheckId =
  | "human_authorization"
  | "permission_active"
  | "not_expired"
  | "network"
  | "asset"
  | "recipient"
  | "amount_valid"
  | "payment_limit"
  | "remaining_budget"
  | "sufficient_funds"
  | "not_duplicate";

export interface PolicyCheck {
  id: PolicyCheckId;
  label: string;
  passed: boolean;
}

export interface PolicyDecision {
  allowed: boolean;
  checks: PolicyCheck[];
}

/** Every check always runs, so the audit trail shows all failures at once. */
export function evaluatePolicy(i: PolicyInput): PolicyDecision {
  const { payment: p } = i;
  const check = (id: PolicyCheckId, label: string, passed: boolean): PolicyCheck => ({ id, label, passed });
  const checks = [
    check("human_authorization", "Requested by the agent's owner", i.requestedBy === i.owner),
    check("permission_active", "Agent is active", i.status === "active"),
    check("not_expired", "Permission has not expired", i.now < i.expiresAt),
    check("network", "Approved network", p.network === i.approvedNetwork),
    check("asset", "Approved asset", p.asset === i.approvedAsset),
    check("recipient", "Approved recipient", i.approvedRecipients.includes(p.recipient)),
    check("amount_valid", "Amount is positive", p.amount > 0n),
    check("payment_limit", "Within the per-payment limit", p.amount <= i.maxPerPayment),
    check("remaining_budget", "Within the remaining budget", i.spent + p.amount <= i.budget),
    check("sufficient_funds", "Vault holds enough funds", p.amount <= i.balance),
    check("not_duplicate", "Not already paid for", !i.duplicate),
  ];
  return { allowed: checks.every((c) => c.passed), checks };
}
