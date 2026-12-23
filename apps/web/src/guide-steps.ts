import type { Agent, Agreement, AgreementDetail } from "./api.ts";
import type { DemoRole } from "./wallet.ts";

export const STEP_COUNT = 8;
export interface Step {
  n: number;
  role: DemoRole;
  title: string;
  text: string;
  /** Where the step happens. */
  to: string;
  /** The milestone to look at on that page. */
  milestone?: number;
  state?: "done" | "off";
}

/** The guide follows the newest agreement made after it started. */
export const guidedAgreement = (all: Agreement[], known: string[]) =>
  all.filter((a) => !known.includes(a.id) && a.status !== "cancelled").sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt))[0];

/** Works out the step from saved and confirmed facts only, so it can't get ahead of them. */
export function nextStep(a: AgreementDetail | undefined, agents: Agent[] | undefined, now = Date.now()): Step {
  if (!a) return { n: 1, role: "Buyer", title: "Create an agreement", text: "Press “Draft agreement” to fill in an example, then “Save and review”.", to: "/agreements/new" };
  const to = `/agreements/${a.id}`;
  if (a.status === "draft") return { n: 2, role: "Buyer", title: "Put it on Stellar", text: "Press “Sign and create”. The terms are fixed after this, and no money moves yet.", to };
  if (a.status === "created") return { n: 3, role: "Buyer", title: "Fund the escrow", text: "Press the “Fund” button. The contract holds the money, not the supplier.", to };

  const docs = (i: number) => a.evidence.filter((e) => e.milestoneIndex === i);
  const m = a.milestones.find((x) => x.status !== "pending" || docs(x.index).length > 0) ?? a.milestones[0]!;
  if (m.status === "released") return { n: STEP_COUNT, role: "Buyer", title: "Demo complete", text: `The escrow paid the supplier for “${m.title}”. Open the transactions below to see it on Stellar.`, to, state: "done" };
  if (m.status !== "pending" && m.status !== "submitted") return { n: STEP_COUNT, role: "Buyer", title: "You took another path", text: `“${m.title}” was disputed or refunded, so the usual steps stop here. You can start the demo again.`, to, state: "off" };

  const at = { to, milestone: m.index };
  if (!docs(m.index).length) return { n: 4, role: "Supplier", title: "Add evidence", text: `Under “${m.title}”, press “Add evidence”, choose “Use a sample document”, then add it.`, ...at };
  if (m.status === "pending" || m.currentEvidenceHash !== m.evidenceHash) return { n: 5, role: "Supplier", title: "Submit it for approval", text: `Under “${m.title}”, press “Submit for approval”. A fingerprint of the document goes on Stellar.`, ...at };

  if (!docs(m.index).some((e) => e.source === "agent")) {
    // The supplier can't see the buyer's agents, so don't guess whether one is ready.
    if (!agents) return { n: 6, role: "Buyer", title: "Back to the buyer", text: "The buyer now sends an agent to check the document.", ...at };
    const ready = agents.some((g) => g.vaultId && g.status === "active" && Date.parse(g.expiresAt) > now && BigInt(g.budget) > BigInt(g.spent));
    const draft = agents.find((g) => g.status === "draft");
    if (!ready)
      return draft
        ? { n: 6, role: "Buyer", title: "Authorize your agent", text: "Press “Authorize and fund”. The agent can never spend more than the limits you sign.", to: `/agents/${draft.id}` }
        : { n: 6, role: "Buyer", title: "Give an agent a budget", text: "Keep the example limits and press “Review agent”.", to: "/agents/new" };
    return { n: 7, role: "Buyer", title: "Send the agent to check it", text: `Under “${m.title}”, press “Verify with an agent”, then “Send agent”. It buys a report by itself, within your limits.`, ...at };
  }
  return { n: 8, role: "Buyer", title: "Approve and pay", text: `Under “${m.title}”, read the agent's report, then press “Approve and pay”. Only you can release the money.`, ...at };
}
