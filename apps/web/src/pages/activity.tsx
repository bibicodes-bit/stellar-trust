import { useQuery } from "@tanstack/react-query";
import { fromUnits } from "@stellar-trust/shared";
import { api, type AuditEvent } from "../api.ts";
import { Badge, Card, Empty, Notice, Page, Ref, short, TX_LABEL, when } from "../ui.tsx";

const LABEL: Record<string, string> = {
  ...TX_LABEL,
  "agreement.drafted": "Agreement drafted",
  "agent.drafted": "Agent drafted",
  "evidence.added": "Evidence added",
  "evidence.analyzed": "Evidence analyzed",
  "approval.requested": "Buyer asked to review",
  "payment.policy_checked": "Spending policy checked",
  "payment.settled": "Agent payment settled",
  "payment.failed": "Agent payment failed",
};
const WHO = { person: "Person", agent: "Agent", assistant: "Stellar Trust AI", system: "System" };

function detail(e: AuditEvent): string {
  const d = e.detail as { title?: string; name?: string; amount?: string; asset?: string; failed?: string[]; error?: string };
  return [
    d.title ?? d.name,
    d.amount && `${fromUnits(d.amount)}${d.asset ? ` ${d.asset}` : ""}`,
    d.failed?.length && `Failed: ${d.failed.map((f) => f.replaceAll("_", " ")).join(", ")}`,
    d.error,
  ].filter(Boolean).join(". ");
}

export function ActivityPage() {
  const { data, error } = useQuery({ queryKey: ["activity"], queryFn: () => api<AuditEvent[]>("/activity") });
  return (
    <Page title="Activity" lead="Who did what, which checks ran, and the transaction that proves it.">
      {error && <Notice tone="bad">{error.message}</Notice>}
      {data && !data.length && <Empty title="Nothing has happened yet" />}
      {!!data?.length && (
        <Card className="p-0">
          <ol className="divide-y divide-line">
            {data.map((e) => (
              <li key={e.id} className="grid gap-x-5 gap-y-1 px-5 py-3.5 text-sm sm:grid-cols-[8.5rem_minmax(0,1fr)_auto]">
                <time className="text-muted" dateTime={e.createdAt}>{when(e.createdAt)}</time>
                <div className="min-w-0">
                  <p className="font-medium">{LABEL[e.action] ?? e.action} {e.outcome !== "ok" && <Badge tone="bad">{e.outcome === "rejected" ? "Refused" : "Failed"}</Badge>}</p>
                  <p className="break-words text-muted">{WHO[e.actorType]} {short(e.actor)}{detail(e) && `. ${detail(e)}`}</p>
                </div>
                <div>{e.txHash && <Ref kind="tx" id={e.txHash} />}</div>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </Page>
  );
}
