import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type Purchase, type Tx } from "../api.ts";
import { Badge, Card, cx, Empty, money, Notice, Page, Ref, Status, TX_LABEL, when } from "../ui.tsx";

interface Row { id: string; group: "agent" | "escrow" | "vault"; label: string; mechanism: string; amount: string; asset: string | null; status: string; tx: boolean; hash?: string; at: string; note?: string }

export function rows(d: { transactions: Tx[]; purchases: Purchase[] }): Row[] {
  const signed = d.transactions
    .filter((t) => t.amount && t.status !== "prepared")
    .map((t): Row => ({
      id: t.id, tx: true, group: t.kind.startsWith("agent.") ? "vault" : "escrow", label: TX_LABEL[t.kind] ?? t.kind,
      mechanism: t.kind.startsWith("agent.") ? "Agent vault contract" : "Soroban escrow contract",
      amount: t.amount!, asset: t.asset, status: t.status, hash: t.hash, at: t.createdAt, note: t.error ?? undefined,
    }));
  const bought = d.purchases
    .filter((p) => p.request.amount)
    .map((p): Row => ({
      id: p.request.id, tx: false, group: "agent", label: `Document Verification, by ${p.agentName}`, mechanism: "x402 agent payment",
      amount: p.request.amount!, asset: p.request.asset, status: p.request.status, hash: p.receipt?.txHash, at: p.request.createdAt,
      note: p.request.status === "rejected" ? p.request.checks.filter((c) => !c.passed).map((c) => c.label).join(", ") : (p.request.error ?? undefined),
    }));
  return [...signed, ...bought].sort((a, b) => b.at.localeCompare(a.at));
}

const FILTERS = [["all", "All"], ["agent", "Agent payments"], ["escrow", "Escrow"], ["vault", "Vault funding"]] as const;

export function PaymentsPage() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const { data, error } = useQuery({ queryKey: ["payments"], queryFn: () => api<{ transactions: Tx[]; purchases: Purchase[] }>("/payments") });
  const list = data ? rows(data).filter((r) => filter === "all" || r.group === filter) : [];
  return (
    <Page title="Payments" lead="Agents pay services through x402. Escrow pays suppliers, and only when a buyer signs.">
      <div role="group" aria-label="Filter payments" className="mb-4 flex flex-wrap gap-1.5">
        {FILTERS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={cx("min-h-11 rounded-full px-4 lg:min-h-9 text-sm", filter === k ? "bg-fill text-on-fill" : "border border-line bg-surface hover:bg-canvas")}>{label}</button>
        ))}
      </div>
      {error && <Notice tone="bad">{error.message}</Notice>}
      {data && !list.length && <Empty picture={3} title="No payments here yet" />}
      {list.length > 0 && (
        <Card className="p-0">
          <ul className="divide-y divide-line text-sm md:hidden">
            {list.map((r) => (
              <li key={r.id} className="space-y-2 p-4">
                <div className="flex justify-between gap-4 text-[15px] font-medium"><span className="min-w-0">{r.label}</span><span className="shrink-0 tabular-nums">{money(r.amount, r.asset)}</span></div>
                <div className="flex flex-wrap items-center gap-2"><Status value={r.status} tx={r.tx} /><Badge tone={r.group === "agent" ? "agent" : "neutral"}>{r.mechanism}</Badge></div>
                {r.note && <p className="text-muted">{r.note}</p>}
                <div className="flex items-center justify-between gap-4 text-muted"><span>{when(r.at)}</span>{r.hash ? <Ref kind="tx" id={r.hash} /> : "None sent"}</div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[660px] text-left text-sm">
              <thead className="border-b border-line text-muted"><tr>{["Payment", "Amount", "Status", "Transaction", "Mechanism"].map((h) => <th key={h} className="px-5 py-3 font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {list.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="max-w-72 px-5 py-3.5 font-medium">{r.label}<p className="mt-0.5 font-normal text-muted">{when(r.at)}</p>{r.note && <p className="mt-0.5 font-normal text-muted">{r.note}</p>}</td>
                    <td className="whitespace-nowrap px-5 py-3.5 tabular-nums">{money(r.amount, r.asset)}</td>
                    <td className="px-5 py-3.5"><Status value={r.status} tx={r.tx} /></td>
                    <td className="px-5 py-3.5">{r.hash ? <Ref kind="tx" id={r.hash} /> : <span className="text-muted">None sent</span>}</td>
                    <td className="px-5 py-3.5"><Badge tone={r.group === "agent" ? "agent" : "neutral"}>{r.mechanism}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </Page>
  );
}
