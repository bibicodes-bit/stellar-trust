import { StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";
import { fromUnits, toUnits } from "./stellar.ts";

export const addressSchema = z
  .string()
  .refine((a) => StrKey.isValidEd25519PublicKey(a), "Enter a valid Stellar address (G...)");

export const amountSchema = z.string().refine((a) => {
  try {
    return toUnits(a) > 0n;
  } catch {
    return false;
  }
}, "Enter an amount above zero with up to 7 decimals");

export const assetSchema = z.enum(["USDC", "XLM"]);

export const milestoneSchema = z.object({
  title: z.string().trim().min(1, "Give the milestone a name").max(120),
  condition: z.string().trim().min(1, "Say what must be true before payment").max(500),
  amount: amountSchema,
  /** ISO timestamp. */
  deadline: z.iso.datetime(),
});

export const agreementInputSchema = z
  .object({
    title: z.string().trim().min(1, "Give the agreement a title").max(160),
    description: z.string().trim().max(2000).default(""),
    seller: addressSchema,
    arbiter: addressSchema,
    asset: assetSchema,
    total: amountSchema,
    milestones: z.array(milestoneSchema).min(1).max(10),
  })
  .superRefine((a, ctx) => {
    if (a.seller === a.arbiter) {
      ctx.addIssue({ code: "custom", path: ["arbiter"], message: "The arbiter must be independent of the seller" });
    }
    const amounts = a.milestones.map((m) => amountSchema.safeParse(m.amount));
    if (amounts.every((x) => x.success) && amountSchema.safeParse(a.total).success) {
      const sum = a.milestones.reduce((s, m) => s + toUnits(m.amount), 0n);
      if (sum !== toUnits(a.total)) {
        ctx.addIssue({
          code: "custom",
          path: ["milestones"],
          message: `Milestones add up to ${fromUnits(sum)}, but the agreement total is ${a.total}`,
        });
      }
    }
    a.milestones.forEach((m, i) => {
      if (Date.parse(m.deadline) <= Date.now()) {
        ctx.addIssue({ code: "custom", path: ["milestones", i, "deadline"], message: "The deadline must be in the future" });
      }
    });
  });

export type AgreementInput = z.infer<typeof agreementInputSchema>;

/** What an assistant may propose. People still supply the parties. */
export const agreementDraftSchema = z.object({
  title: z.string(),
  description: z.string(),
  asset: assetSchema,
  total: z.string().describe("Decimal amount, for example 2000"),
  milestones: z.array(
    z.object({
      title: z.string(),
      condition: z.string().describe("What must be true before this milestone is paid"),
      amount: z.string(),
      days: z.number().int().describe("Days from today until the deadline"),
    }),
  ),
  missing: z.array(z.string()).describe("Information the user still needs to provide"),
  explanation: z.string().describe("Two or three plain sentences explaining the agreement"),
});
export type AgreementDraft = z.infer<typeof agreementDraftSchema>;

export const agentInputSchema = z
  .object({
    name: z.string().trim().min(1, "Give the agent a name").max(80),
    purpose: z.string().trim().min(1, "Say what the agent is for").max(500),
    asset: assetSchema,
    maxPerPayment: amountSchema,
    budget: amountSchema,
    expiresAt: z.iso.datetime(),
    serviceIds: z.array(z.string()).min(1, "Approve at least one service"),
  })
  .refine((a) => toUnits(a.maxPerPayment) <= toUnits(a.budget), {
    path: ["maxPerPayment"],
    message: "The per-payment limit cannot exceed the budget",
  })
  .refine((a) => Date.parse(a.expiresAt) > Date.now(), {
    path: ["expiresAt"],
    message: "The expiry must be in the future",
  });
export type AgentInput = z.infer<typeof agentInputSchema>;
