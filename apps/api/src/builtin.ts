/**
 * Answers without a language model, for when no AI is set up or the AI service
 * cannot answer. Everything here only reads, except that a draft is offered for
 * review. It says it is not AI.
 */
import { fromUnits, toUnits } from "@stellar-trust/shared";
import { desc, inArray } from "drizzle-orm";
import { agentDetail, listAgents } from "./agents.ts";
import { agreementDetail, listAgreements } from "./agreements.ts";
import type { ChatResult, EvidenceAnalysis } from "./ai.ts";
import type { Ctx } from "./context.ts";
import { draftWithRules } from "./draft.ts";
import { transactions } from "./schema.ts";

const day = (d: Date) => d.toISOString().slice(0, 10);
const list = (items: string[]) => items.map((i) => `• ${i}`).join("\n");

const HELP = `I can answer these from your own records:
${list([
  "What is waiting on me?",
  "How much can my agents still spend?",
  "Show my agreements",
  "Show my recent payments",
  "Draft an agreement worth 700 XLM: 700 after delivery",
])}`;

async function waiting(c: Ctx, who: string): Promise<string> {
  const live = (await listAgreements(c, who)).filter((a) => ["draft", "created", "funded"].includes(a.status));
  const todo: string[] = [];
  for (const row of live) {
    const a = await agreementDetail(c, who, row.id);
    if (a.buyer === who && a.status === "draft") todo.push(`${a.title}: review it and sign to put it on Stellar.`);
    if (a.buyer === who && a.status === "created") todo.push(`${a.title}: fund the escrow.`);
    if (a.status !== "funded") continue;
    for (const m of a.milestones) {
      const name = `${a.title}, ${m.title}`;
      const changed = m.currentEvidenceHash !== m.evidenceHash;
      if (a.seller === who && m.status === "pending") todo.push(`${name}: ${m.currentEvidenceHash ? "submit your evidence" : "add evidence"}. Due ${day(m.deadline)}.`);
      if (a.seller === who && m.status === "submitted" && changed) todo.push(`${name}: submit again, because you added evidence.`);
      if (a.buyer === who && m.status === "submitted" && !changed) todo.push(`${name}: review the evidence and decide.`);
      if (a.buyer === who && m.status === "pending" && m.deadline < new Date()) todo.push(`${name}: was due ${day(m.deadline)}. You can ask for a refund on the agreement page.`);
      if (a.arbiter === who && m.status === "disputed") todo.push(`${name}: rule on the dispute.`);
    }
  }
  return todo.length ? `Waiting on you:\n${list(todo)}` : "Nothing is waiting on you.";
}

async function spending(c: Ctx, who: string): Promise<string> {
  const mine = await listAgents(c, who);
  if (!mine.length) return "You have no agents yet. Create one on the Agents page.";
  const lines = await Promise.all(
    mine.map(async (a) => {
      const left = `${fromUnits(toUnits(fromUnits(a.budget)) - toUnits(fromUnits(a.spent)))} of ${fromUnits(a.budget)} ${a.asset} budget left, at most ${fromUnits(a.maxPerPayment)} per payment`;
      const held = await agentDetail(c, who, a.id).then((d) => `. Its vault holds ${fromUnits(d.vaultBalance)} ${a.asset}`, () => "");
      const until = a.expiresAt < new Date() ? `Expired ${day(a.expiresAt)}` : `Expires ${day(a.expiresAt)}`;
      return `${a.name} (${a.status}): ${left}${held}. ${until}.`;
    }),
  );
  return `Your agents:\n${list(lines)}`;
}

async function agreementsList(c: Ctx, who: string): Promise<string> {
  const all = await listAgreements(c, who);
  if (!all.length) return "You have no agreements yet. Start one on the Agreements page.";
  const rest = all.length > 8 ? `\nThe other ${all.length - 8} are on the Agreements page.` : "";
  return `Your agreements:\n${list(
    all.slice(0, 8).map((a) => `${a.title} (${a.status}): ${fromUnits(a.total)} ${a.asset}, ${a.milestones.filter((m) => m.status === "released").length} of ${a.milestones.length} milestones paid.`),
  )}${rest}`;
}

async function payments(c: Ctx, who: string): Promise<string> {
  const ids = (await listAgreements(c, who)).map((a) => a.id);
  const escrow = ids.length
    ? await c.db.select().from(transactions).where(inArray(transactions.agreementId, ids)).orderBy(desc(transactions.createdAt)).limit(5)
    : [];
  const bought = (await Promise.all((await listAgents(c, who)).map((a) => agentDetail(c, who, a.id).then((d) => d.requests.map((r) => ({ agent: a.name, ...r })), () => []))))
    .flat()
    .sort((x, y) => y.request.createdAt.getTime() - x.request.createdAt.getTime())
    .slice(0, 5);
  const lines = [
    ...bought.map((b) => `${day(b.request.createdAt)}, x402 by ${b.agent}: ${b.request.status}${b.receipt ? `, ${fromUnits(b.receipt.amount)} ${b.receipt.asset}` : ""}.`),
    ...escrow.map((t) => `${day(t.createdAt)}, escrow ${t.kind}: ${t.status}.`),
  ];
  return lines.length ? `Most recent:\n${list(lines)}\nThe Payments page has every transaction.` : "No payments yet.";
}

export async function builtInChat(c: Ctx, who: string, message: string): Promise<ChatResult> {
  const say = (reply: string): ChatResult => ({ reply, actions: [] });
  const q = message.toLowerCase();
  if (/^\W*(please |can you |could you |i want to )*(approve|release|refund|sign|pay|buy|send|increase|raise|change|freeze|dispute)\b/.test(q))
    return say("I can't do that. You approve, refund and dispute on the agreement page, and change or freeze an agent on its page. You sign each step yourself.");
  if (/\b(draft|write|create|make|prepare)\b.*\bagreement\b/s.test(q)) {
    if (!/\d/.test(q)) return say("Tell me the amounts and when each is paid. For example: draft an agreement worth 2,000 XLM: 500 when the order is confirmed, 1,500 after delivery.");
    const draft = draftWithRules(message);
    return { reply: "I filled in a draft from the amounts you gave. Review every field before you save it.", draft, actions: ["Drafted an agreement"] };
  }
  if (/waiting|to.?do\b|next|attention|pending|need/.test(q)) return say(await waiting(c, who));
  if (/payment|paid|receipt|transaction/.test(q)) return say(await payments(c, who));
  if (/agents?\b|spend|budget|limit/.test(q)) return say(await spending(c, who));
  if (/agreement|milestone|escrow|status/.test(q)) return say(await agreementsList(c, who));
  return say(HELP);
}

const COMMON = new Set("after before buyer seller reviews review evidence when with from that this have been they their will must each milestone reviewed confirmed complete completed".split(" "));
const words = (s: string) => [...new Set(s.toLowerCase().match(/\p{L}{4,}/gu) ?? [])].filter((w) => !COMMON.has(w));

interface Finding { check: string; result: string; detail: string }
function findings(content: string): Finding[] {
  try {
    const f = JSON.parse(content).report.findings;
    return Array.isArray(f) ? f : [];
  } catch {
    return [];
  }
}

/** Compares words and reads agent reports. It does not understand a document. */
export function builtInAnalysis(
  m: { title: string; condition: string; deadline: Date },
  items: { source: string; content: string; title: string; createdAt: Date }[],
): EvidenceAnalysis {
  const own = items.filter((e) => e.source === "seller");
  const reports = items.filter((e) => e.source === "agent").flatMap((e) => findings(e.content));
  const text = own.map((e) => `${e.title}\n${e.content}`).join("\n").toLowerCase();
  const wanted = words(`${m.title} ${m.condition}`);
  const [found, absent] = [wanted.filter((w) => text.includes(w)), wanted.filter((w) => !text.includes(w))];
  const of = (result: string) => reports.filter((f) => f.result === result).map((f) => `Agent report, ${f.check}: ${f.detail}`);
  const inconsistencies = of("fail");
  const missing = of("missing");
  const late = own.filter((e) => e.createdAt > m.deadline);
  if (late.length) inconsistencies.push(`Added after the deadline of ${day(m.deadline)}: ${late.map((e) => e.title).join(", ")}`);
  if (absent.length) missing.push(`Words from the milestone that the evidence does not use: ${absent.join(", ")}`);
  if (!reports.length) missing.push("A check of the document's sums, dates and codes. The buyer's agent can buy one.");
  return {
    summary: "These are simple checks, not AI. They compare words with the milestone and read any agent report. They do not understand the document, so read it yourself.",
    details: [],
    supports: [...(found.length ? [`The evidence uses these words from the milestone: ${found.join(", ")}`] : []), ...of("pass")],
    inconsistencies,
    missing,
    recommendation: inconsistencies.length ? "do_not_approve_yet" : missing.length ? "ask_for_more" : "ready_for_review",
  };
}
