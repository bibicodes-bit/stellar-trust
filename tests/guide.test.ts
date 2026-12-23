import { describe, expect, it } from "vitest";
import type { Agent, AgreementDetail, Evidence, Milestone } from "../apps/web/src/api.ts";
import { guidedAgreement, nextStep } from "../apps/web/src/guide-steps.ts";

const milestone = (over: Partial<Milestone> = {}) => ({ index: 0, title: "Production", status: "pending", evidenceHash: null, currentEvidenceHash: null, ...over }) as Milestone;
const doc = (source: Evidence["source"], milestoneIndex = 0) => ({ source, milestoneIndex }) as Evidence;
const agreement = (status: AgreementDetail["status"], m: Partial<Milestone> = {}, evidence: Evidence[] = []) =>
  ({ id: "a1", status, createdAt: "2026-12-01T00:00:00Z", evidence, milestones: [milestone(m), milestone({ index: 1, title: "Delivery" })] }) as AgreementDetail;
const agent = (over: Partial<Agent> = {}) => ({ id: "g1", vaultId: "C1", status: "active", expiresAt: "2099-01-01T00:00:00Z", budget: "20", spent: "0", ...over }) as Agent;
const submitted = { status: "submitted", evidenceHash: "h", currentEvidenceHash: "h" } as const;

describe("guided demo", () => {
  it("follows one purchase from start to finish", () => {
    const at = (...p: Parameters<typeof nextStep>) => { const s = nextStep(...p); return [s.n, s.role, s.to]; };
    expect(at(undefined, [])).toEqual([1, "Buyer", "/agreements/new"]);
    expect(at(agreement("draft"), [])).toEqual([2, "Buyer", "/agreements/a1"]);
    expect(at(agreement("created"), [])).toEqual([3, "Buyer", "/agreements/a1"]);
    expect(at(agreement("funded"), [])).toEqual([4, "Supplier", "/agreements/a1"]);
    expect(at(agreement("funded", { currentEvidenceHash: "h" }, [doc("seller")]), [])).toEqual([5, "Supplier", "/agreements/a1"]);
    expect(at(agreement("funded", submitted, [doc("seller")]), [])).toEqual([6, "Buyer", "/agents/new"]);
    expect(at(agreement("funded", submitted, [doc("seller")]), [agent({ status: "draft", vaultId: null })])).toEqual([6, "Buyer", "/agents/g1"]);
    expect(at(agreement("funded", submitted, [doc("seller")]), [agent()])).toEqual([7, "Buyer", "/agreements/a1"]);
    expect(at(agreement("funded", submitted, [doc("seller"), doc("agent")]), [agent()])).toEqual([8, "Buyer", "/agreements/a1"]);
  });
  it("is complete only once the escrow has paid", () => {
    expect(nextStep(agreement("funded", submitted, [doc("seller"), doc("agent")]), [agent()]).state).toBeUndefined();
    expect(nextStep(agreement("funded", { status: "released" }, [doc("seller")]), []).state).toBe("done");
    expect(nextStep(agreement("funded", { status: "disputed" }, [doc("seller")]), []).state).toBe("off");
  });
  it("does not guess about agents the supplier can't see", () => {
    expect(nextStep(agreement("funded", submitted, [doc("seller")]), undefined)).toMatchObject({ n: 6, role: "Buyer", to: "/agreements/a1" });
  });
  it("asks for a new submission when the evidence changed", () => {
    expect(nextStep(agreement("funded", { ...submitted, currentEvidenceHash: "h2" }, [doc("seller")]), [agent()]).n).toBe(5);
  });
  it("does not count agents that can no longer pay", () => {
    for (const g of [agent({ status: "frozen" }), agent({ spent: "20" }), agent({ expiresAt: "2020-01-01T00:00:00Z" })])
      expect(nextStep(agreement("funded", submitted, [doc("seller")]), [g]).to).toBe("/agents/new");
  });
  it("follows the newest agreement made after it started", () => {
    const old = agreement("funded");
    const fresh = { ...agreement("draft"), id: "a2", createdAt: "2026-12-02T00:00:00Z" };
    expect(guidedAgreement([old], ["a1"])).toBeUndefined();
    expect(guidedAgreement([old, fresh], ["a1"])?.id).toBe("a2");
    expect(guidedAgreement([old, { ...fresh, status: "cancelled" }], ["a1"])).toBeUndefined();
  });
});
