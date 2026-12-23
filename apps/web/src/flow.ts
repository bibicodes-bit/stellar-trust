import type { Agreement } from "./api.ts";

/** Where an agreement's money is, from milestone states that Stellar has confirmed. */
export function moneyFlow(a: Pick<Agreement, "status" | "milestones">) {
  const funded = a.status === "funded" || a.status === "closed";
  const sum = (...states: string[]) => (funded ? a.milestones.filter((m) => states.includes(m.status)).reduce((s, m) => s + BigInt(m.amount), 0n) : 0n);
  return {
    funded,
    held: sum("pending", "submitted", "disputed"),
    paid: sum("released"),
    returned: sum("refunded"),
    /** Divided by the arbiter. We store the milestone's amount, not each side's share. */
    ruled: sum("resolved"),
  };
}
