import type { AgreementDraft } from "@stellar-trust/shared";
import { fromUnits, toUnits } from "@stellar-trust/shared";

/**
 * Drafts an agreement without a language model, so the core flow works with no
 * API key. It only understands amounts with a reason, such as "$700 after
 * production", and it says so.
 */
export function draftWithRules(prompt: string): AgreementDraft {
  const money = String.raw`(?:\$|usdc\s*|xlm\s*)?(\d[\d,]*(?:\.\d{1,7})?)\s*(?:usdc|xlm|usd|dollars)?`;
  const clause = new RegExp(`${money}\\s+(?:(?:is\\s+)?(?:released?|paid|due)\\s+)?(when|once|after|on|upon|at)\\s+([^,.;]+)`, "gi");
  const clean = (s: string) => s.replace(/,/g, "");
  const items = [...prompt.matchAll(clause)].map((m) => ({
    amount: clean(m[1]!),
    condition: m[3]!.replace(/\s+and\s*(?:\$?[\d,.]+)?\s*$/i, "").trim(),
  }));
  const sum = items.length ? fromUnits(items.reduce((s, i) => s + toUnits(i.amount), 0n)) : "0";
  const stated = new RegExp(`(?:worth|total(?:\\s+of)?|for)\\s+${money}`, "i").exec(prompt)?.[1];
  const title = (s: string) => {
    const t = s.replace(/^(the|a|an)\s+/i, "").replace(/\s+(is|are|has been|have been)\s+/i, " ");
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  const missing = ["The seller's Stellar address", "An independent arbiter's Stellar address"];
  if (!items.length) missing.unshift("Milestones, written like “$500 when the order is confirmed”");
  if (stated && toUnits(clean(stated)) !== toUnits(sum)) missing.unshift(`Milestones that add up to ${clean(stated)} (they add up to ${sum})`);
  return {
    title: "Supplier agreement",
    description: prompt.trim().slice(0, 2000),
    asset: /\bxlm\b/i.test(prompt) ? "XLM" : "USDC",
    total: stated ? clean(stated) : sum,
    milestones: items.map((i, n) => ({
      title: title(i.condition).slice(0, 120),
      condition: `Buyer reviews evidence for: ${i.condition}`,
      amount: i.amount,
      days: 14 * (n + 1),
    })),
    missing,
    explanation: "Drafted by a simple text parser, because no AI key is set up. Check every field.",
  };
}
