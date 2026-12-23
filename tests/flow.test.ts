import { describe, expect, it } from "vitest";
import type { Agreement, Milestone } from "../apps/web/src/api.ts";
import { moneyFlow } from "../apps/web/src/flow.ts";

const agreement = (status: Agreement["status"], ...states: Milestone["status"][]) =>
  ({ status, milestones: states.map((s, i) => ({ index: i, status: s, amount: String(10n ** BigInt(i)) })) }) as Agreement;

describe("money flow", () => {
  it("shows no movement before the escrow is funded", () => {
    for (const s of ["draft", "created", "cancelled"] as const) expect(moneyFlow(agreement(s, "pending", "pending"))).toEqual({ funded: false, held: 0n, paid: 0n, returned: 0n, ruled: 0n });
  });
  it("accounts for every milestone exactly once", () => {
    expect(moneyFlow(agreement("funded", "pending", "submitted", "disputed", "released", "refunded", "resolved"))).toEqual({ funded: true, held: 111n, paid: 1_000n, returned: 10_000n, ruled: 100_000n });
  });
  it("holds nothing once the agreement is closed", () => {
    expect(moneyFlow(agreement("closed", "released", "refunded"))).toMatchObject({ held: 0n, paid: 1n, returned: 10n });
  });
});
