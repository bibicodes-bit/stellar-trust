import type { PolicyCheck } from "@stellar-trust/shared";
import { bigint, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

const created = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const ts = (n: string) => timestamp(n, { withTimezone: true });

/** A user is a Stellar account that proved control of its key. */
export const users = pgTable("users", {
  address: text("address").primaryKey(),
  createdAt: created(),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
});

/** What a person says about themselves. Nothing here is verified. */
export const profiles = pgTable("profiles", {
  address: text("address").primaryKey(),
  name: text("name").notNull().default(""),
  business: text("business").notNull().default(""),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** An address lands here only after its owner entered the code we sent. */
export const profileEmails = pgTable("profile_emails", {
  address: text("address").primaryKey(),
  email: text("email").notNull(),
  verifiedAt: ts("verified_at").notNull().defaultNow(),
});

/** One row per code sent. Also what the sending limits count. */
export const emailCodes = pgTable("email_codes", {
  id: text("id").primaryKey(),
  address: text("address").notNull(),
  email: text("email").notNull(),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: ts("expires_at").notNull(),
  createdAt: created(),
});

export const authChallenges = pgTable("auth_challenges", {
  id: text("id").primaryKey(),
  address: text("address").notNull(),
  message: text("message").notNull(),
  expiresAt: ts("expires_at").notNull(),
});

export const sessions = pgTable("sessions", {
  /** SHA-256 of the bearer token. The token itself is never stored. */
  tokenHash: text("token_hash").primaryKey(),
  address: text("address").notNull(),
  expiresAt: ts("expires_at").notNull(),
});

export const agreements = pgTable("agreements", {
  id: text("id").primaryKey(),
  /** Set once the agreement exists in the escrow contract. */
  chainId: bigint("chain_id", { mode: "number" }),
  contractId: text("contract_id").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  buyer: text("buyer").notNull(),
  seller: text("seller").notNull(),
  arbiter: text("arbiter").notNull(),
  asset: text("asset").notNull(),
  /** Base units, as text, because they exceed a safe integer. */
  total: text("total").notNull(),
  termsHash: text("terms_hash").notNull(),
  status: text("status").notNull().default("draft"),
  createdAt: created(),
});

export const milestones = pgTable("milestones", {
  id: serial("id").primaryKey(),
  agreementId: text("agreement_id").notNull().references(() => agreements.id),
  index: integer("index").notNull(),
  title: text("title").notNull(),
  condition: text("condition").notNull(),
  amount: text("amount").notNull(),
  deadline: ts("deadline").notNull(),
  status: text("status").notNull().default("pending"),
  evidenceHash: text("evidence_hash"),
  /** Set when a person or the assistant asks the buyer to review. */
  approvalRequestedAt: ts("approval_requested_at"),
}, (t) => [uniqueIndex("milestone_position").on(t.agreementId, t.index)]);

export const evidence = pgTable("evidence", {
  id: text("id").primaryKey(),
  agreementId: text("agreement_id").notNull().references(() => agreements.id),
  milestoneIndex: integer("milestone_index").notNull(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  contentHash: text("content_hash").notNull(),
  /** "seller" evidence is what the on-chain hash covers. "agent" is review material. */
  source: text("source").notNull(),
  addedBy: text("added_by").notNull(),
  receiptId: text("receipt_id"),
  createdAt: created(),
});

export const analyses = pgTable("analyses", {
  id: text("id").primaryKey(),
  agreementId: text("agreement_id").notNull().references(() => agreements.id),
  milestoneIndex: integer("milestone_index").notNull(),
  evidenceHash: text("evidence_hash").notNull(),
  model: text("model").notNull(),
  result: jsonb("result").notNull(),
  createdAt: created(),
});

/** An agent and its spending policy. The vault contract holds the same policy. */
export const agents = pgTable("agents", {
  id: text("id").primaryKey(),
  owner: text("owner").notNull(),
  name: text("name").notNull(),
  purpose: text("purpose").notNull(),
  publicKey: text("public_key").notNull(),
  vaultId: text("vault_id"),
  asset: text("asset").notNull(),
  network: text("network").notNull(),
  maxPerPayment: text("max_per_payment").notNull(),
  budget: text("budget").notNull(),
  spent: text("spent").notNull().default("0"),
  expiresAt: ts("expires_at").notNull(),
  serviceIds: jsonb("service_ids").$type<string[]>().notNull(),
  recipients: jsonb("recipients").$type<string[]>().notNull(),
  status: text("status").notNull().default("draft"),
  createdAt: created(),
});

export const paymentRequests = pgTable("payment_requests", {
  id: text("id").primaryKey(),
  agentId: text("agent_id").notNull().references(() => agents.id),
  agreementId: text("agreement_id"),
  milestoneIndex: integer("milestone_index"),
  serviceId: text("service_id").notNull(),
  /** Same agent, service and document. Unique while a payment is live or done. */
  dedupeKey: text("dedupe_key").notNull(),
  activeKey: text("active_key").unique(),
  asset: text("asset"),
  recipient: text("recipient"),
  amount: text("amount"),
  /** checking | paying | paid | rejected | failed | unconfirmed */
  status: text("status").notNull(),
  checks: jsonb("checks").$type<PolicyCheck[]>().notNull().default([]),
  requirement: jsonb("requirement"),
  error: text("error"),
  createdAt: created(),
});

export const receipts = pgTable("receipts", {
  id: text("id").primaryKey(),
  paymentRequestId: text("payment_request_id").notNull().references(() => paymentRequests.id),
  agentId: text("agent_id").notNull(),
  serviceUrl: text("service_url").notNull(),
  payer: text("payer").notNull(),
  recipient: text("recipient").notNull(),
  asset: text("asset").notNull(),
  amount: text("amount").notNull(),
  txHash: text("tx_hash").notNull().unique(),
  ledger: integer("ledger"),
  facilitator: text("facilitator"),
  settlement: jsonb("settlement").notNull(),
  response: jsonb("response").notNull(),
  createdAt: created(),
});

/** Transactions that a person signs in their wallet. */
export const transactions = pgTable("transactions", {
  id: text("id").primaryKey(),
  hash: text("hash").notNull().unique(),
  kind: text("kind").notNull(),
  signer: text("signer").notNull(),
  agreementId: text("agreement_id"),
  milestoneIndex: integer("milestone_index"),
  agentId: text("agent_id"),
  asset: text("asset"),
  amount: text("amount"),
  /** prepared | submitted | confirmed | failed */
  status: text("status").notNull().default("prepared"),
  ledger: integer("ledger"),
  error: text("error"),
  createdAt: created(),
  confirmedAt: ts("confirmed_at"),
});

export const auditEvents = pgTable("audit_events", {
  id: serial("id").primaryKey(),
  actor: text("actor").notNull(),
  /** person | agent | assistant | system */
  actorType: text("actor_type").notNull(),
  action: text("action").notNull(),
  outcome: text("outcome").notNull(),
  detail: jsonb("detail").notNull().default({}),
  agreementId: text("agreement_id"),
  agentId: text("agent_id"),
  txHash: text("tx_hash"),
  createdAt: created(),
});
